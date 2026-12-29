import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { unpackArchive } from './archive.js'
import { createBackupArchive, readCredentialRefs, SELF_PACKAGE_NAME } from './backup.js'
import { decryptJson } from './crypto.js'
import { BackupError } from './errors.js'

const CREDENTIAL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const SESSION_PREFIX = 'history/sessions/'
const ATTACHMENT_PREFIX = 'history/attachments/v1/'
const PROFILE_PATCH = 'config/profile.cordis.patch.yml'
const HOME_PATCH = 'config/home.cordis.patch.yml'
const AGENTS_FILE = 'config/AGENTS.md'
const AGENT_PRESETS_PREFIX = 'config/agent-presets/'
const WORKSPACE_FILE = 'history/workspace.json'
const CREDENTIALS_FILE = 'secrets/credentials.enc.json'

/**
 * Check whether a resolved path stays inside a directory.
 * @param {string} root - containing directory.
 * @param {string} target - candidate path.
 * @returns {boolean} true when target is root or below it.
 */
function isInside(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}

/**
 * Write a file through a same-directory temporary file, preserving an existing symlink by
 * writing through to its target. Used for profile patch files and other user configuration.
 * @param {string} path - destination path.
 * @param {Uint8Array | string} data - bytes or text to write.
 */
export function writeFileAtomic(path, data) {
  let destination = path
  try {
    if (lstatSync(path).isSymbolicLink()) destination = resolve(dirname(path), readlinkSync(path))
  } catch {}
  mkdirSync(dirname(destination), { recursive: true })
  const temporary = `${destination}.tmp-${randomBytes(4).toString('hex')}`
  try {
    writeFileSync(temporary, data)
    renameSync(temporary, destination)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {}
    throw error
  }
}

function countWorkspaces(document) {
  const workspaces = document?.tables?.workspaces
  return workspaces && typeof workspaces === 'object' && !Array.isArray(workspaces) ? Object.keys(workspaces).length : 0
}

function uniqueArray(target, extra) {
  const out = Array.isArray(target) ? [...target] : []
  for (const item of Array.isArray(extra) ? extra : []) if (typeof item === 'string' && !out.includes(item)) out.push(item)
  return out
}

/**
 * Merge the source PC's workspace registry into the target one. Existing target workspaces
 * win; missing source workspaces, environments, and session memberships are added.
 * @param {string | null} existingText - target workspace.json, or null when absent.
 * @param {Uint8Array} backupBytes - source workspace registry.
 * @returns {{text: string | null, added: number, merged: boolean, warning: string | null}}
 */
export function mergeWorkspaceRegistry(existingText, backupBytes) {
  let backup
  try {
    backup = JSON.parse(Buffer.from(backupBytes).toString('utf8'))
  } catch {
    return { text: existingText, added: 0, merged: false, warning: 'The backup workspace registry is invalid and was skipped.' }
  }
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    return { text: existingText, added: 0, merged: false, warning: 'The backup workspace registry is invalid and was skipped.' }
  }
  if (existingText === null) {
    return { text: JSON.stringify(backup, null, 2) + '\n', added: countWorkspaces(backup), merged: true, warning: null }
  }
  let existing
  try {
    existing = JSON.parse(existingText)
  } catch {
    return { text: existingText, added: 0, merged: false, warning: 'The target workspace registry could not be parsed; it was left unchanged.' }
  }
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
    return { text: existingText, added: 0, merged: false, warning: 'The target workspace registry has an unexpected format; it was left unchanged.' }
  }
  if (existing.unit?.name !== backup.unit?.name || existing.unit?.version !== backup.unit?.version) {
    return { text: existingText, added: 0, merged: false, warning: 'The workspace registry version differs from this DSH build; workspace metadata was not merged.' }
  }

  const out = structuredClone(existing)
  out.global ??= {}
  out.tables ??= {}
  out.tables.workspaces ??= {}
  out.tables.environments ??= {}
  const sourceWorkspaces = backup.tables?.workspaces && typeof backup.tables.workspaces === 'object' ? backup.tables.workspaces : {}
  const sourceEnvironments = backup.tables?.environments && typeof backup.tables.environments === 'object' ? backup.tables.environments : {}
  let added = 0
  for (const [id, workspace] of Object.entries(sourceWorkspaces)) {
    if (!out.tables.workspaces[id]) {
      out.tables.workspaces[id] = structuredClone(workspace)
      added += 1
    } else if (out.tables.workspaces[id] && typeof out.tables.workspaces[id] === 'object') {
      out.tables.workspaces[id].sessionIds = uniqueArray(out.tables.workspaces[id].sessionIds, workspace?.sessionIds)
    }
  }
  for (const [id, environment] of Object.entries(sourceEnvironments)) {
    if (!out.tables.environments[id]) out.tables.environments[id] = structuredClone(environment)
  }
  for (const field of ['workspaceIds', 'archivedSessionIds', 'pinnedSessionIds']) {
    out.global[field] = uniqueArray(out.global[field], backup.global?.[field])
  }
  if (!out.global.defaultWorkspaceId && typeof backup.global?.defaultWorkspaceId === 'string') {
    out.global.defaultWorkspaceId = backup.global.defaultWorkspaceId
  }
  if (out.global.initialized === undefined) out.global.initialized = backup.global?.initialized === true
  return { text: JSON.stringify(out, null, 2) + '\n', added, merged: true, warning: null }
}

function safeTarget(root, rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.includes('\\') || rel.includes('\0') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
    throw new BackupError('invalid-archive', 'The backup contains an unsafe restore path.')
  }
  const parts = rel.split('/')
  if (parts.some(part => part === '' || part === '.' || part === '..')) throw new BackupError('invalid-archive', 'The backup contains an unsafe restore path.')
  const target = join(root, ...parts)
  if (!isInside(root, target)) throw new BackupError('invalid-archive', 'The backup contains an unsafe restore path.')
  return target
}

function writeMissingFile(root, rel, data, mtimeMs) {
  const target = safeTarget(root, rel)
  mkdirSync(dirname(target), { recursive: true })
  try {
    writeFileSync(target, data, { flag: 'wx' })
  } catch (error) {
    if (error.code === 'EEXIST') return false
    throw error
  }
  if (Number.isFinite(mtimeMs)) {
    try {
      utimesSync(target, new Date(mtimeMs), new Date(mtimeMs))
    } catch {}
  }
  return true
}

function mergeHistory(prepared, context) {
  const { home } = context
  const { entries, mtimes } = prepared
  const sessionsRoot = join(home, 'sessions')
  const attachmentsRoot = join(home, 'attachments', 'v1')
  const summary = {
    sessionsCopied: 0,
    sessionsSkipped: 0,
    sessionFilesCopied: 0,
    sessionFilesSkipped: 0,
    attachmentsCopied: 0,
    attachmentsSkipped: 0,
    workspacesAdded: 0,
    warnings: [],
  }
  for (const name of [...entries.keys()].sort()) {
    if (name.startsWith(SESSION_PREFIX)) {
      const rel = name.slice(SESSION_PREFIX.length)
      if (rel.length === 0) continue
      const copied = writeMissingFile(sessionsRoot, rel, entries.get(name), mtimes.get(name))
      if (basename(rel).startsWith('session.')) {
        if (copied) summary.sessionsCopied += 1
        else summary.sessionsSkipped += 1
      }
      if (copied) summary.sessionFilesCopied += 1
      else summary.sessionFilesSkipped += 1
    } else if (name.startsWith(ATTACHMENT_PREFIX)) {
      const rel = name.slice(ATTACHMENT_PREFIX.length)
      if (rel.length === 0) continue
      const copied = writeMissingFile(attachmentsRoot, rel, entries.get(name), mtimes.get(name))
      if (copied) summary.attachmentsCopied += 1
      else summary.attachmentsSkipped += 1
    }
  }

  const workspaceBytes = entries.get(WORKSPACE_FILE)
  if (workspaceBytes) {
    const workspacePath = join(home, 'storages', 'workspace.json')
    let existingText = null
    try {
      existingText = readFileSync(workspacePath, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') summary.warnings.push('The target workspace registry could not be read; it was left unchanged.')
    }
    if (existingText !== null || !summary.warnings.some(message => message.includes('workspace registry'))) {
      const merged = mergeWorkspaceRegistry(existingText, workspaceBytes)
      if (merged.warning) summary.warnings.push(merged.warning)
      if (merged.text !== null && merged.text !== existingText) {
        writeFileAtomic(workspacePath, merged.text)
        summary.workspacesAdded = merged.added
      }
    }
  }
  return summary
}

function pluginDiagnostic(result) {
  const error = result?.error
  if (error && typeof error === 'object') {
    const value = error.diagnostic || error.code || error.message
    if (typeof value === 'string' && value.length > 0) return value.slice(0, 600)
  }
  if (typeof result?.packageResult?.output === 'string' && result.packageResult.output.trim().length > 0) {
    const output = result.packageResult.output.trim()
    return output.slice(-600)
  }
  return 'The plugin manager did not report a diagnostic.'
}

function pluginSucceeded(result) {
  if (result === undefined || result === null) return true
  if (result.error) return false
  return result.application !== 'failed' && result.application !== 'cancelled'
}

async function installPluginPlan({ manifest, entries, pluginManager, context, selfName, warnings }) {
  if (!pluginManager || typeof pluginManager.installBundle !== 'function' || typeof pluginManager.listBundles !== 'function') {
    throw new BackupError('plugin-manager-unavailable', 'The DSH plugin manager is unavailable; plugins could not be reinstalled.')
  }
  let installed
  try {
    const list = await pluginManager.listBundles({})
    installed = new Map((Array.isArray(list) ? list : []).map(bundle => [bundle.name, bundle]))
  } catch {
    throw new BackupError('plugin-inventory-failed', 'The installed plugin list could not be read; restore was stopped before changing anything.')
  }
  const results = []
  for (const plugin of manifest.plugins) {
    if (plugin.name === selfName || plugin.source === 'self') {
      results.push({ name: plugin.name, status: 'kept', reason: 'The active Backup & Restore plugin is kept in place.' })
      continue
    }
    const existing = installed.get(plugin.name)
    if (existing?.installed === true) {
      if (plugin.enabled && existing.enabled === false && typeof pluginManager.setBundleEnabled === 'function') {
        try {
          const enabled = await pluginManager.setBundleEnabled(plugin.name, true)
          if (!pluginSucceeded(enabled)) {
            warnings.push(`Plugin ${plugin.name} is installed but could not be enabled: ${pluginDiagnostic(enabled)}`)
            results.push({ name: plugin.name, status: 'skipped', reason: 'Already installed; enabling failed.' })
          } else {
            results.push({ name: plugin.name, status: 'enabled', reason: 'Already installed; enabled to match the backup.' })
          }
        } catch (error) {
          warnings.push(`Plugin ${plugin.name} is installed but could not be enabled: ${error.message}`)
          results.push({ name: plugin.name, status: 'skipped', reason: 'Already installed; enabling failed.' })
        }
      } else {
        results.push({ name: plugin.name, status: 'skipped', reason: 'Already installed on this PC; not changed.' })
      }
      continue
    }
    let installSpec
    if (plugin.source === 'local') {
      if (!plugin.localDir) {
        throw new BackupError('plugin-install-failed', `Local plugin ${plugin.name} was not included in this backup.`, { plugins: results })
      }
      const prefix = `plugins/local/${plugin.localDir}/`
      const localEntries = [...entries.entries()].filter(([name]) => name.startsWith(prefix))
      if (localEntries.length === 0) {
        throw new BackupError('plugin-install-failed', `The archived local plugin ${plugin.name} is missing from this backup.`, { plugins: results })
      }
      const base = join(context.home, 'local-plugins')
      let target = join(base, plugin.localDir)
      try {
        lstatSync(target)
        target = `${target}-restored-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`
      } catch {}
      for (const [name, data] of localEntries) {
        const rel = name.slice(prefix.length)
        writeMissingFile(target, rel, data, undefined)
      }
      installSpec = target
    } else if (plugin.source === 'local-unavailable') {
      throw new BackupError('plugin-install-failed', `Local plugin ${plugin.name} could not be included in this backup; install it manually on this PC and try again.`, { plugins: results })
    } else {
      installSpec = plugin.installSpec || plugin.spec
    }
    const options = { enabled: Boolean(plugin.enabled) }
    if (plugin.source === 'registry') options.saveExact = true
    let result
    try {
      result = await pluginManager.installBundle(installSpec, options)
    } catch (error) {
      throw new BackupError('plugin-install-failed', `Plugin ${plugin.name} could not be installed: ${error.message}`, { plugins: results })
    }
    if (!pluginSucceeded(result)) {
      throw new BackupError('plugin-install-failed', `Plugin ${plugin.name} could not be installed: ${pluginDiagnostic(result)}`, { plugins: results })
    }
    if (result?.application === 'restart-required') warnings.push(`Plugin ${plugin.name} was installed but needs a DSH restart to activate.`)
    results.push({ name: plugin.name, status: 'installed', version: plugin.version ?? undefined })
  }
  return results
}

async function restoreCredentialRefs(refs, credentials) {
  if (!credentials || typeof credentials.set !== 'function') {
    throw new BackupError('credentials-unavailable', 'The DSH credential store is unavailable; API keys could not be restored.')
  }
  const names = Object.keys(refs).sort()
  const restored = []
  for (const name of names) {
    if (!CREDENTIAL_NAME.test(name) || typeof refs[name] !== 'string' || refs[name].length === 0) {
      throw new BackupError('invalid-archive', 'The backup contains an invalid API-key entry.')
    }
    try {
      await credentials.set(name, refs[name])
      restored.push(name)
    } catch {
      throw new BackupError('credentials-restore-failed', `The API key "${name}" could not be saved to the DSH credential store.`, { restored })
    }
  }
  return restored
}

function restoreConfigFiles(prepared, context, warnings) {
  const { manifest, entries } = prepared
  const result = { profilePatch: false, homePatch: false, agents: false, agentPresets: 0, subagentSettings: false }
  if (manifest.config.profilePatch && entries.has(PROFILE_PATCH)) {
    writeFileAtomic(context.patchPath || join(context.profileDir, 'cordis.patch.yml'), entries.get(PROFILE_PATCH))
    result.profilePatch = true
  } else {
    warnings.push('The backup did not include a profile cordis.patch.yml; existing profile configuration was left in place.')
  }
  if (manifest.config.homePatch && entries.has(HOME_PATCH)) {
    writeFileAtomic(join(context.home, 'cordis.patch.yml'), entries.get(HOME_PATCH))
    result.homePatch = true
  } else if (manifest.config.homePatch) {
    warnings.push('The backup marked a home-level cordis.patch.yml as included, but it is missing from the archive.')
  }
  if (manifest.config.agents && entries.has(AGENTS_FILE)) {
    writeFileAtomic(join(context.home, 'AGENTS.md'), entries.get(AGENTS_FILE))
    result.agents = true
  }
  const presetRoot = join(context.home, '.agent-presets')
  const restoredPresets = new Set()
  for (const [name, data] of [...entries.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    if (!name.startsWith(AGENT_PRESETS_PREFIX)) continue
    const rel = name.slice(AGENT_PRESETS_PREFIX.length)
    if (rel.length === 0) continue
    writeFileAtomic(safeTarget(presetRoot, rel), data)
    restoredPresets.add(rel)
  }
  result.agentPresets = restoredPresets.size
  result.subagentSettings = manifest.config.subagentSettings === true
  if (manifest.config.agentPresets === true && restoredPresets.size === 0) {
    warnings.push('The backup marked agent presets as included, but no preset files were found in the archive.')
  }
  return result
}

/**
 * Validate an archive and decrypt its API-key payload in memory, producing a preview
 * and an opaque prepared value. No files are written here.
 * @param {object} options - archive bytes, optional password, and destination context.
 * @returns {{preview: object, prepared: object}}
 */
export function prepareRestore({ archive, password, context }) {
  const { manifest, entries, mtimes } = unpackArchive(archive)
  let refs = null
  let apiKeyNames = []
  const credentialCount = manifest.credentials?.count ?? 0
  if (manifest.includes.credentials && credentialCount > 0) {
    if (typeof password !== 'string' || password.length === 0) {
      throw new BackupError('password-required', 'This backup contains encrypted API keys. Enter its backup password.')
    }
    const encrypted = entries.get(CREDENTIALS_FILE)
    if (!encrypted) throw new BackupError('invalid-archive', 'The encrypted API-key data is missing from this backup.')
    let envelope
    try {
      envelope = JSON.parse(Buffer.from(encrypted).toString('utf8'))
    } catch {
      throw new BackupError('invalid-archive', 'The encrypted API-key data is invalid.')
    }
    const payload = decryptJson(envelope, password)
    if (!payload || typeof payload !== 'object' || !payload.refs || typeof payload.refs !== 'object' || Array.isArray(payload.refs)) {
      throw new BackupError('invalid-archive', 'The decrypted API-key data has an unexpected format.')
    }
    refs = {}
    for (const [name, value] of Object.entries(payload.refs)) {
      if (!CREDENTIAL_NAME.test(name) || typeof value !== 'string' || value.length === 0) {
        throw new BackupError('invalid-archive', 'The backup contains an invalid API-key entry.')
      }
      refs[name] = value
    }
    apiKeyNames = Object.keys(refs).sort()
    if (apiKeyNames.length !== credentialCount) throw new BackupError('invalid-archive', 'The API-key count does not match the backup manifest.')
  } else if (manifest.includes.credentials && credentialCount === 0) {
    refs = {}
  }

  const warnings = []
  if (manifest.source.dshVersion !== context.dshVersion) {
    warnings.push(`This backup was made with DSH ${manifest.source.dshVersion}; this PC runs ${context.dshVersion}. Review the result after restoring.`)
  }
  if (manifest.source.profileName !== context.profileName) {
    warnings.push(`The backup came from profile "${manifest.source.profileName}" and will be restored into "${context.profileName}".`)
  }
  if (manifest.source.platform !== context.platform || manifest.source.arch !== context.arch) {
    warnings.push(`The backup came from ${manifest.source.platform}/${manifest.source.arch} and is being restored on ${context.platform}/${context.arch}. Local drifts can occur.`)
  }
  if (manifest.includes.history) {
    warnings.push('Workspace entries keep the project paths from the source PC. Fix those paths in DSH if they differ on the new PC.')
  }
  const localPlugins = manifest.plugins.filter(plugin => plugin.source === 'local')
  if (localPlugins.length > 0) {
    warnings.push(`Included local plugins are packaged in this archive: ${localPlugins.map(plugin => plugin.name).join(', ')}.`)
  }
  if (apiKeyNames.length > 0) {
    try {
      const targetNames = new Set(Object.keys(readCredentialRefs(context.home)))
      const overwritten = apiKeyNames.filter(name => targetNames.has(name))
      if (overwritten.length > 0) {
        warnings.push(`Restoring API keys will overwrite ${overwritten.length} existing key${overwritten.length === 1 ? '' : 's'} on this PC: ${overwritten.join(', ')}. All other existing keys stay.`)
      }
    } catch {
      warnings.push('Existing API keys on this PC could not be compared; matching names will be overwritten by the backup.')
    }
  }
  if (manifest.plugins.some(plugin => plugin.source === 'local-unavailable')) {
    warnings.push('Some local plugins were not included in this backup and must be installed manually on the new PC.')
  }
  if (Array.isArray(manifest.warnings)) warnings.push(...manifest.warnings.filter(message => typeof message === 'string'))

  const preview = {
    createdAt: manifest.createdAt,
    dshVersion: manifest.source.dshVersion,
    profileName: manifest.source.profileName,
    platform: manifest.source.platform,
    arch: manifest.source.arch,
    includes: manifest.includes,
    config: manifest.config,
    subagent: manifest.subagent ?? null,
    counts: manifest.counts,
    workspace: manifest.workspace,
    plugins: manifest.plugins.map(plugin => ({ name: plugin.name, version: plugin.version ?? null, enabled: plugin.enabled, source: plugin.source })),
    apiKeyNames,
    hasCredentials: refs !== null && apiKeyNames.length > 0,
    hasHistory: manifest.includes.history && manifest.counts.sessions + manifest.counts.attachments > 0,
    warnings,
  }
  const prepared = { manifest, entries, mtimes, refs, apiKeyNames, password: refs !== null ? password : undefined, context }
  return { preview, prepared }
}

/**
 * Apply a prepared restore. Configuration is restored last so a live Host can finish
 * the operation before HMR reloads the restored profile.
 * @param {object} options - prepared value, selected restore options, current context and DSH services.
 * @returns {Promise<object>} non-secret restore result for the UI.
 */
export async function applyRestore({ prepared, options = {}, context, services, now = Date.now() }) {
  const { manifest, entries, mtimes, refs, password } = prepared
  const restoreHistory = Boolean(options.includeHistory) && manifest.includes.history
  const restoreCredentials = Boolean(options.includeCredentials) && refs !== null
  const selfName = context.selfName || SELF_PACKAGE_NAME
  const warnings = []
  const pluginResults = []

  let rollbackBackup = null
  try {
    const backupDir = join(context.home, 'backups')
    mkdirSync(backupDir, { recursive: true })
    const rollbackName = `pre-restore-${new Date(now).toISOString().replace(/[:.]/g, '-')}-${randomBytes(2).toString('hex')}.zip`
    const rollbackPath = join(backupDir, rollbackName)
    let rollback
    try {
      rollback = createBackupArchive({
        ...context,
        includeHistory: true,
        includeCredentials: restoreCredentials,
        password: restoreCredentials ? password : undefined,
        now,
      })
    } catch (error) {
      if (!(error instanceof BackupError) || error.code !== 'backup-too-large') throw error
      warnings.push('The automatic pre-restore backup was too large to include chat history; it contains configuration and plugins only.')
      rollback = createBackupArchive({
        ...context,
        includeHistory: false,
        includeCredentials: restoreCredentials,
        password: restoreCredentials ? password : undefined,
        now,
      })
    }
    writeFileSync(rollbackPath, rollback.archive, { mode: 0o600 })
    rollbackBackup = rollbackPath
  } catch (error) {
    const detail = error instanceof BackupError ? error.message : 'The automatic pre-restore backup could not be created.'
    throw new BackupError('rollback-failed', `Restore did not start: the automatic pre-restore backup could not be created. ${detail}`)
  }

  try {
    pluginResults.push(...await installPluginPlan({ manifest, entries, pluginManager: services?.pluginManager, context, selfName, warnings }))
  } catch (error) {
    if (error instanceof BackupError) error.details = { ...(error.details || {}), rollbackBackup, plugins: pluginResults }
    throw error
  }

  let historyResult = null
  if (restoreHistory) {
    try {
      historyResult = mergeHistory({ manifest, entries, mtimes }, context)
      warnings.push(...historyResult.warnings)
    } catch (error) {
      const wrapped = new BackupError('history-restore-failed', `Chat history could not be restored: ${error.message}`, { rollbackBackup, plugins: pluginResults })
      throw wrapped
    }
  }

  let credentialResult = null
  if (restoreCredentials) {
    try {
      const restored = await restoreCredentialRefs(refs, services?.credentials)
      credentialResult = { restored: restored.length, names: restored }
    } catch (error) {
      if (error instanceof BackupError) error.details = { ...(error.details || {}), rollbackBackup, plugins: pluginResults }
      throw error
    }
  }

  let configResult
  try {
    configResult = restoreConfigFiles({ manifest, entries }, context, warnings)
  } catch (error) {
    throw new BackupError('config-restore-failed', `Configuration could not be restored: ${error.message}`, { rollbackBackup, plugins: pluginResults })
  }
  return {
    ok: true,
    restartRequired: true,
    rollbackBackup,
    plugins: pluginResults,
    history: historyResult,
    credentials: credentialResult,
    config: configResult,
    warnings: [...new Set(warnings)],
  }
}

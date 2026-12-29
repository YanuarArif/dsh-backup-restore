import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { parse as parseYaml, parseDocument } from 'yaml'

import { FORMAT, FORMAT_VERSION, MAX_EXTRACTED_BYTES, packArchive } from './archive.js'
import { assertBackupPassword, encryptJson } from './crypto.js'
import { BackupError } from './errors.js'

export const SELF_PACKAGE_NAME = 'dsh-backup-restore'

const CREDENTIAL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const LOCAL_IGNORED_DIRS = new Set(['.git', 'node_modules', '.pnpm'])
const AGENT_PRESETS_DIR = '.agent-presets'
const AGENT_PRESETS_PREFIX = 'config/agent-presets/'
const SUBAGENT_SNAPSHOT_FILE = 'config/subagent.settings.json'
const JS_TAG = { tag: 'tag:yaml.org,2002:js', resolve: source => ({ __jsExpr: source }) }

function fileIfPresent(path) {
  try {
    const stat = statSync(path)
    return stat.isFile() ? { stat } : undefined
  } catch {
    return undefined
  }
}

function readTextIfPresent(path) {
  const present = fileIfPresent(path)
  return present ? readFileSync(path, 'utf8') : null
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Parse one DSH entry-list patch. The Loader's `!!js` tag is preserved as data so
 * profile patches containing expressions can still be summarized without evaluation.
 * @param {string | null} text - YAML text, or null when the patch is absent.
 * @returns {{rows: object[] | null, error: string | null}} parsed rows or a warning.
 */
function parsePatchRows(text) {
  if (typeof text !== 'string' || text.trim() === '') return { rows: [], error: null }
  try {
    const document = parseDocument(text, { customTags: [JS_TAG] })
    if (document.errors.length > 0) return { rows: null, error: document.errors[0].message }
    const value = document.toJS()
    if (value === null || value === undefined) return { rows: [], error: null }
    if (!Array.isArray(value)) return { rows: null, error: 'the patch is not a top-level array' }
    return { rows: value, error: null }
  } catch (error) {
    return { rows: null, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Flatten top-level patch rows, insert lists, and nested group entry lists. */
function flattenPatchRows(patches) {
  const rows = []
  const visitEntry = (entry) => {
    if (!isPlainObject(entry)) return
    if (typeof entry.id === 'string' || typeof entry.name === 'string') rows.push(entry)
    if (entry.group === true && Array.isArray(entry.config)) {
      for (const child of entry.config) visitEntry(child)
    }
  }
  for (const patch of patches) {
    if (!isPlainObject(patch)) continue
    if (Array.isArray(patch.insert)) for (const entry of patch.insert) visitEntry(entry)
    if (typeof patch.id === 'string') visitEntry(patch)
  }
  return rows
}

/** Apply patch rows by entry id; a later config replaces the earlier config wholesale. */
function effectivePatchRows(patches) {
  const byId = new Map()
  const anonymous = []
  for (const row of flattenPatchRows(patches)) {
    if (typeof row.id !== 'string') {
      anonymous.push(row)
      continue
    }
    const previous = byId.get(row.id)
    const next = { ...(previous || {}), ...row }
    if (row.config === undefined && previous) next.config = previous.config
    byId.set(row.id, next)
  }
  return [...byId.values(), ...anonymous]
}

function emptySubagentSettings() {
  return {
    limits: { maxDepth: null, maxActiveSubagents: null },
    modelSelection: { enabled: null, allowedModels: [], defaultModel: null },
    tools: [],
    control: null,
    defaultAgentPreset: null,
  }
}

function extractSubagentSettings(rows) {
  const settings = emptySubagentSettings()
  for (const row of rows) {
    const config = isPlainObject(row.config) ? row.config : {}
    if (row.name === '@deepseek-ai/dsh-subagent' || row.id === 'subagent') {
      if (Number.isFinite(config.maxDepth)) settings.limits.maxDepth = config.maxDepth
      if (Number.isFinite(config.maxActiveSubagents)) settings.limits.maxActiveSubagents = config.maxActiveSubagents
    }
    if (row.name === '@deepseek-ai/dsh-tool-subagent/model-selection-settings' || row.id === 'subagent-model-selection-settings') {
      if (typeof config.enabled === 'boolean') settings.modelSelection.enabled = config.enabled
      if (Array.isArray(config.allowedModels)) {
        settings.modelSelection.allowedModels = config.allowedModels
          .filter(route => isPlainObject(route) && typeof route.provider === 'string' && typeof route.model === 'string')
          .map(route => ({ provider: route.provider, model: route.model }))
      }
      if (isPlainObject(config.defaultModel) && typeof config.defaultModel.provider === 'string' && typeof config.defaultModel.model === 'string') {
        settings.modelSelection.defaultModel = { provider: config.defaultModel.provider, model: config.defaultModel.model }
      }
    }
    if (row.name === '@deepseek-ai/dsh-tool-subagent' && typeof config.toolName === 'string') {
      settings.tools.push({
        id: typeof row.id === 'string' ? row.id : null,
        toolName: config.toolName,
        agentPreset: typeof config.agentPreset === 'string' ? config.agentPreset : null,
        provider: typeof config.provider === 'string' ? config.provider : null,
        maxDepth: Number.isFinite(config.maxDepth) || config.maxDepth === 'provider-managed' ? config.maxDepth : null,
        modelSelection: config.modelSelection === true,
        enabled: row.disabled === undefined || row.disabled === false,
      })
    }
    if (row.name === '@deepseek-ai/dsh-tool-subagent-control' || row.id === 'tool-subagent-control') {
      settings.control = {
        enabled: row.disabled === undefined || row.disabled === false,
        interrupt: config.interrupt !== false,
      }
    }
    if (row.id === 'agent-preset-registry' && typeof config.default === 'string') {
      settings.defaultAgentPreset = config.default
    }
  }
  settings.tools.sort((left, right) => (left.toolName || '').localeCompare(right.toolName || '') || (left.id || '').localeCompare(right.id || ''))
  return settings
}

function subagentSettingsIncluded(settings) {
  return settings.limits.maxDepth !== null
    || settings.limits.maxActiveSubagents !== null
    || settings.modelSelection.enabled !== null
    || settings.tools.length > 0
    || settings.control !== null
    || settings.defaultAgentPreset !== null
}

/**
 * Summarize the subagent-related rows written by the profile and home patches.
 * Home patch rows win over profile rows for the same entry id. This never evaluates
 * expressions and never fails a backup because of an unreadable summary.
 * @param {{profilePatch: string | null, homePatch: string | null}} texts - patch texts.
 * @returns {{included: boolean, settings: object, warnings: string[]}} safe summary.
 */
export function summarizeSubagentSettings({ profilePatch, homePatch }) {
  const warnings = []
  const patches = []
  for (const [label, text] of [['profile', profilePatch], ['home', homePatch]]) {
    if (typeof text !== 'string' || text.trim() === '') continue
    const parsed = parsePatchRows(text)
    if (parsed.rows === null) {
      warnings.push(`Subagent settings could not be summarized from the ${label} patch. The patch file itself is still backed up.`)
      continue
    }
    patches.push(...parsed.rows)
  }
  const settings = extractSubagentSettings(effectivePatchRows(patches))
  return { included: subagentSettingsIncluded(settings), settings, warnings }
}

function collectAgentPresets(home) {
  const entries = listRegularFiles(join(home, AGENT_PRESETS_DIR))
  return {
    files: entriesToFiles(entries, AGENT_PRESETS_PREFIX),
    names: entries.map(entry => entry.rel),
  }
}

/**
 * Read regular files below one root without following symlinks.
 * @param {string} root - absolute source directory.
 * @param {Set<string>} [ignoredDirs] - directory basenames to skip.
 * @returns {Array<{rel: string, full: string, size: number, mtimeMs: number}>} sorted files.
 */
export function listRegularFiles(root, ignoredDirs = new Set()) {
  const result = []
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      if (error.code === 'ENOENT') continue
      throw new BackupError('backup-failed', `A directory could not be read: ${basename(dir)}`)
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) stack.push(full)
      } else if (entry.isFile()) {
        const stat = statSync(full)
        result.push({ rel: relative(root, full).split(sep).join('/'), full, size: stat.size, mtimeMs: stat.mtimeMs })
      }
    }
  }
  result.sort((a, b) => a.rel.localeCompare(b.rel))
  return result
}

function entriesToFiles(entries, prefix) {
  let total = 0
  const files = []
  for (const entry of entries) {
    total += entry.size
    if (total > MAX_EXTRACTED_BYTES) throw new BackupError('backup-too-large', 'The selected data is larger than the 512 MB uncompressed limit.')
    files.push({ path: `${prefix}${entry.rel}`, data: readFileSync(entry.full), mtimeMs: entry.mtimeMs })
  }
  return files
}

/**
 * Read API-key references from the local DSH credential store. Grant records are
 * deliberately ignored: they are opaque login/session records, not API keys.
 * @param {string} home - DSH home.
 * @returns {Record<string, string>} named API-key values.
 */
export function readCredentialRefs(home) {
  const path = join(home, '.credentials.yaml')
  if (!fileIfPresent(path)) return {}
  let document
  try {
    document = parseYaml(readFileSync(path, 'utf8'))
  } catch {
    throw new BackupError('credentials-unreadable', 'The DSH credential store could not be read. Fix or remove .credentials.yaml and try again.')
  }
  if (document === null || document === undefined) return {}
  if (typeof document !== 'object' || Array.isArray(document)) {
    throw new BackupError('credentials-unreadable', 'The DSH credential store has an unexpected format.')
  }
  const refs = document.refs
  if (refs === null || refs === undefined) return {}
  if (typeof refs !== 'object' || Array.isArray(refs)) {
    throw new BackupError('credentials-unreadable', 'The DSH credential store has an unexpected refs section.')
  }
  const result = {}
  for (const [name, value] of Object.entries(refs)) {
    if (!CREDENTIAL_NAME.test(name) || typeof value !== 'string' || value.length === 0) {
      throw new BackupError('credentials-unreadable', 'The DSH credential store contains an invalid API-key entry.')
    }
    result[name] = value
  }
  return result
}

/**
 * Return only the names in the API-key section, or null when the file cannot be read.
 * @param {string} home - DSH home.
 * @returns {string[] | null} key names.
 */
export function credentialKeyNames(home) {
  try {
    return Object.keys(readCredentialRefs(home))
  } catch {
    return null
  }
}

/** Read the active profile package manifest. */
export function readProfileManifest(profileDir) {
  try {
    const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('not an object')
    return manifest
  } catch {
    throw new BackupError('profile-unreadable', 'The active DSH profile package.json could not be read.')
  }
}

function installedVersion(profileDir, name) {
  try {
    const manifest = JSON.parse(readFileSync(join(profileDir, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : null
  } catch {
    return null
  }
}

function localSpecPath(spec, profileDir, home) {
  let value = spec.slice(5)
  if (value === '~') value = home
  else if (value.startsWith('~/') || value.startsWith('~\\')) value = join(home, value.slice(2))
  const absolute = isAbsolute(value) ? value : resolve(profileDir, value)
  return realpathSync(absolute)
}

function safeLocalFolder(name) {
  return name.replace(/^@/, '').replace(/[^A-Za-z0-9._-]+/g, '__').slice(0, 100) || 'plugin'
}

function isRegistryRange(spec) {
  return /^(?:~|\^)?\d/.test(spec) || spec === 'latest' || spec === '*'
}

/**
 * Describe user-added plugins and collect portable copies of locally linked plugins.
 * @param {{profileDir: string, home: string, selfName?: string}} options - profile locations.
 * @returns {{plugins: object[], files: object[], warnings: string[]}} plugin manifest and vendored files.
 */
export function collectPlugins({ profileDir, home, selfName = SELF_PACKAGE_NAME }) {
  const profile = readProfileManifest(profileDir)
  const dependencies = profile.dependencies && typeof profile.dependencies === 'object' ? profile.dependencies : {}
  const bundles = Array.isArray(profile.dsh?.profile?.bundles) ? profile.dsh.profile.bundles : []
  const bundleNames = bundles.filter(name => typeof name === 'string')
  const ordered = [...bundleNames.filter(name => Object.hasOwn(dependencies, name))]
  for (const name of Object.keys(dependencies)) if (!ordered.includes(name)) ordered.push(name)
  const plugins = []
  const files = []
  const warnings = []

  for (const name of ordered) {
    const spec = typeof dependencies[name] === 'string' ? dependencies[name] : ''
    if (spec.length === 0) continue
    const enabled = bundleNames.includes(name)
    const version = installedVersion(profileDir, name)
    const isSelf = name === selfName
    if (isSelf) {
      plugins.push({ name, spec, version, enabled, source: 'self', installSpec: null, localDir: null })
      continue
    }
    if (spec.startsWith('link:') || spec.startsWith('file:')) {
      try {
        const dir = localSpecPath(spec, profileDir, home)
        const stat = statSync(dir)
        if (!stat.isDirectory()) throw new Error('not a directory')
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        if (pkg.name !== name) throw new Error('package name mismatch')
        const localDir = safeLocalFolder(name)
        const vendored = entriesToFiles(listRegularFiles(dir, LOCAL_IGNORED_DIRS), `plugins/local/${localDir}/`)
        files.push(...vendored)
        plugins.push({ name, spec, version: typeof pkg.version === 'string' ? pkg.version : version, enabled, source: 'local', installSpec: null, localDir })
      } catch {
        warnings.push(`Local plugin ${name} could not be included. Only a registry or Git copy can be reinstalled on the new PC.`)
        plugins.push({ name, spec, version, enabled, source: 'local-unavailable', installSpec: null, localDir: null })
      }
      continue
    }
    if (isRegistryRange(spec) && version) {
      plugins.push({ name, spec, version, enabled, source: 'registry', installSpec: `${name}@${version}`, localDir: null })
    } else {
      plugins.push({ name, spec, version, enabled, source: 'external', installSpec: spec, localDir: null })
    }
  }
  return { plugins, files, warnings }
}

function collectConfigFiles({ home, profileDir, patchPath }) {
  const config = { profilePatch: false, homePatch: false, agents: false }
  const files = []
  const texts = { profilePatch: null, homePatch: null }
  const add = (sourcePath, archivePath, key) => {
    const present = fileIfPresent(sourcePath)
    if (!present) return
    const data = readFileSync(sourcePath)
    files.push({ path: archivePath, data, mtimeMs: present.stat.mtimeMs })
    config[key] = true
    if (key === 'profilePatch' || key === 'homePatch') texts[key] = data.toString('utf8')
  }
  add(patchPath || join(profileDir, 'cordis.patch.yml'), 'config/profile.cordis.patch.yml', 'profilePatch')
  add(join(home, 'cordis.patch.yml'), 'config/home.cordis.patch.yml', 'homePatch')
  add(join(home, 'AGENTS.md'), 'config/AGENTS.md', 'agents')
  return { config, files, texts }
}

function collectHistory(home) {
  const sessionsRoot = join(home, 'sessions')
  const attachmentsRoot = join(home, 'attachments', 'v1')
  const sessionEntries = listRegularFiles(sessionsRoot)
  const attachmentEntries = listRegularFiles(attachmentsRoot)
  const files = [
    ...entriesToFiles(sessionEntries, 'history/sessions/'),
    ...entriesToFiles(attachmentEntries, 'history/attachments/v1/'),
  ]
  const workspacePath = join(home, 'storages', 'workspace.json')
  const workspace = fileIfPresent(workspacePath)
  if (workspace) files.push({ path: 'history/workspace.json', data: readFileSync(workspacePath), mtimeMs: workspace.stat.mtimeMs })
  const sessionFiles = sessionEntries.filter(entry => basename(entry.rel).startsWith('session.')).length
  const sessionBytes = sessionEntries.reduce((sum, entry) => sum + entry.size, 0)
  const attachmentBytes = attachmentEntries.reduce((sum, entry) => sum + entry.size, 0)
  return {
    files,
    workspaceIncluded: Boolean(workspace),
    counts: { sessions: sessionFiles, sessionFiles: sessionEntries.length, sessionBytes, attachments: attachmentEntries.length, attachmentBytes },
  }
}

/**
 * Build a complete portable backup archive.
 * @param {object} options - source locations, metadata, selection, and optional PIN.
 * @returns {{archive: Uint8Array, manifest: object}}
 */
export function createBackupArchive({
  home,
  profileDir,
  patchPath,
  dshVersion,
  profileName,
  selfName = SELF_PACKAGE_NAME,
  selfVersion = 'unknown',
  platform = process.platform,
  arch = process.arch,
  includeHistory = true,
  includeCredentials = true,
  password,
  now = Date.now(),
}) {
  if (typeof home !== 'string' || typeof profileDir !== 'string') throw new BackupError('backup-failed', 'The active DSH profile paths are unavailable.')
  const includedHistory = Boolean(includeHistory)
  const { config, files: configFiles, texts } = collectConfigFiles({ home, profileDir, patchPath })
  const subagentSummary = summarizeSubagentSettings(texts)
  const agentPresets = collectAgentPresets(home)
  const subagent = {
    included: subagentSummary.included || agentPresets.names.length > 0,
    settings: subagentSummary.settings,
    agentPresets: agentPresets.names,
  }
  config.agentPresets = agentPresets.names.length > 0
  config.subagentSettings = subagentSummary.included
  const pluginCollection = collectPlugins({ profileDir, home, selfName })
  const subagentSnapshot = {
    schemaVersion: 1,
    createdAt: new Date(now).toISOString(),
    source: { dshVersion: String(dshVersion || 'unknown'), profileName: String(profileName || ''), platform, arch },
    subagent,
    note: 'Audit snapshot. Restore uses config/profile.cordis.patch.yml and config/home.cordis.patch.yml as the authoritative settings sources.',
  }
  const files = [
    ...configFiles,
    ...agentPresets.files,
    {
      path: SUBAGENT_SNAPSHOT_FILE,
      data: Buffer.from(JSON.stringify(subagentSnapshot, null, 2) + '\n', 'utf8'),
      mtimeMs: now,
    },
    ...pluginCollection.files,
  ]
  let historyCounts = { sessions: 0, sessionFiles: 0, sessionBytes: 0, attachments: 0, attachmentBytes: 0 }
  let workspaceIncluded = false
  if (includedHistory) {
    const history = collectHistory(home)
    files.push(...history.files)
    historyCounts = history.counts
    workspaceIncluded = history.workspaceIncluded
  }

  let refs = {}
  if (includeCredentials) refs = readCredentialRefs(home)
  const includedCredentials = Object.keys(refs).length > 0
  let passwordRequired = false
  if (includedCredentials) {
    assertBackupPassword(password)
    passwordRequired = true
    const envelope = encryptJson({ refs }, password)
    files.push({
      path: 'secrets/credentials.enc.json',
      data: Buffer.from(JSON.stringify(envelope, null, 2), 'utf8'),
      mtimeMs: now,
    })
  }

  const manifest = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    createdAt: new Date(now).toISOString(),
    generator: { name: selfName, version: selfVersion },
    source: { dshVersion: String(dshVersion || 'unknown'), profileName: String(profileName || ''), platform, arch },
    includes: { config: true, history: includedHistory, credentials: includedCredentials, subagent: subagent.included },
    config,
    subagent,
    plugins: pluginCollection.plugins,
    warnings: [...subagentSummary.warnings, ...pluginCollection.warnings],
    counts: {
      sessions: historyCounts.sessions,
      sessionFiles: historyCounts.sessionFiles,
      sessionBytes: historyCounts.sessionBytes,
      attachments: historyCounts.attachments,
      attachmentBytes: historyCounts.attachmentBytes,
      plugins: pluginCollection.plugins.length,
      localPlugins: pluginCollection.plugins.filter(plugin => plugin.source === 'local').length,
      apiKeys: Object.keys(refs).length,
      agentPresets: agentPresets.names.length,
      subagentTools: subagent.settings.tools.filter(tool => tool.enabled).length,
    },
    credentials: includedCredentials
      ? { encrypted: true, count: Object.keys(refs).length, passwordRequired, encryption: 'scrypt-aes-256-gcm', kdf: 'scrypt', cipher: 'aes-256-gcm' }
      : null,
    workspace: { included: workspaceIncluded },
  }
  return packArchive(files, manifest)
}

/**
 * Lightweight information for the Backup & Restore page.
 * @param {object} options - source locations and runtime metadata.
 * @returns {object} non-secret counts and runtime facts.
 */
export function getBackupInfo({
  home,
  profileDir,
  patchPath,
  dshVersion,
  profileName,
  selfVersion = 'unknown',
  platform = process.platform,
  arch = process.arch,
}) {
  let plugins = []
  try {
    plugins = collectPlugins({ profileDir, home }).plugins
  } catch {
    plugins = []
  }
  const sessionEntries = listRegularFiles(join(home, 'sessions'))
  const attachmentEntries = listRegularFiles(join(home, 'attachments', 'v1'))
  const workspace = fileIfPresent(join(home, 'storages', 'workspace.json'))
  let workspaces = 0
  if (workspace) {
    try {
      const data = JSON.parse(readFileSync(join(home, 'storages', 'workspace.json'), 'utf8'))
      workspaces = data?.tables?.workspaces && typeof data.tables.workspaces === 'object' ? Object.keys(data.tables.workspaces).length : 0
    } catch {
      workspaces = 0
    }
  }
  const names = credentialKeyNames(home)
  let subagent = { included: false, settings: emptySubagentSettings() }
  try {
    subagent = summarizeSubagentSettings({
      profilePatch: readTextIfPresent(patchPath || join(profileDir, 'cordis.patch.yml')),
      homePatch: readTextIfPresent(join(home, 'cordis.patch.yml')),
    })
  } catch {
    subagent = { included: false, settings: emptySubagentSettings() }
  }
  const agentPresetEntries = listRegularFiles(join(home, AGENT_PRESETS_DIR))
  return {
    dshVersion: String(dshVersion || 'unknown'),
    profileName: String(profileName || ''),
    platform,
    arch,
    pluginVersion: selfVersion,
    counts: {
      sessions: sessionEntries.filter(entry => basename(entry.rel).startsWith('session.')).length,
      sessionBytes: sessionEntries.reduce((sum, entry) => sum + entry.size, 0),
      attachments: attachmentEntries.length,
      attachmentBytes: attachmentEntries.reduce((sum, entry) => sum + entry.size, 0),
      workspaces,
      plugins: plugins.length,
      localPlugins: plugins.filter(plugin => plugin.source === 'local').length,
      apiKeys: names === null ? null : names.length,
      agentPresets: agentPresetEntries.length,
      subagentTools: subagent.settings.tools.filter(tool => tool.enabled).length,
    },
    configPresent: {
      profilePatch: Boolean(fileIfPresent(patchPath || join(profileDir, 'cordis.patch.yml'))),
      homePatch: Boolean(fileIfPresent(join(home, 'cordis.patch.yml'))),
      agents: Boolean(fileIfPresent(join(home, 'AGENTS.md'))),
      agentPresets: agentPresetEntries.length > 0,
      subagentSettings: subagent.included,
    },
    apiKeyNames: names ?? [],
  }
}

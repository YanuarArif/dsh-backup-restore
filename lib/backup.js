import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { parse as parseYaml } from 'yaml'

import { FORMAT, FORMAT_VERSION, MAX_EXTRACTED_BYTES, packArchive } from './archive.js'
import { assertBackupPassword, encryptJson } from './crypto.js'
import { BackupError } from './errors.js'

export const SELF_PACKAGE_NAME = 'dsh-backup-restore'

const CREDENTIAL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const LOCAL_IGNORED_DIRS = new Set(['.git', 'node_modules', '.pnpm'])

function fileIfPresent(path) {
  try {
    const stat = statSync(path)
    return stat.isFile() ? { stat } : undefined
  } catch {
    return undefined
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
  const add = (sourcePath, archivePath, key) => {
    const present = fileIfPresent(sourcePath)
    if (!present) return
    files.push({ path: archivePath, data: readFileSync(sourcePath), mtimeMs: present.stat.mtimeMs })
    config[key] = true
  }
  add(patchPath || join(profileDir, 'cordis.patch.yml'), 'config/profile.cordis.patch.yml', 'profilePatch')
  add(join(home, 'cordis.patch.yml'), 'config/home.cordis.patch.yml', 'homePatch')
  add(join(home, 'AGENTS.md'), 'config/AGENTS.md', 'agents')
  return { config, files }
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
  const { config, files: configFiles } = collectConfigFiles({ home, profileDir, patchPath })
  const pluginCollection = collectPlugins({ profileDir, home, selfName })
  const files = [...configFiles, ...pluginCollection.files]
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
    includes: { config: true, history: includedHistory, credentials: includedCredentials },
    config,
    plugins: pluginCollection.plugins,
    warnings: [...pluginCollection.warnings],
    counts: {
      sessions: historyCounts.sessions,
      sessionFiles: historyCounts.sessionFiles,
      sessionBytes: historyCounts.sessionBytes,
      attachments: historyCounts.attachments,
      attachmentBytes: historyCounts.attachmentBytes,
      plugins: pluginCollection.plugins.length,
      localPlugins: pluginCollection.plugins.filter(plugin => plugin.source === 'local').length,
      apiKeys: Object.keys(refs).length,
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
    },
    configPresent: {
      profilePatch: Boolean(fileIfPresent(patchPath || join(profileDir, 'cordis.patch.yml'))),
      homePatch: Boolean(fileIfPresent(join(home, 'cordis.patch.yml'))),
      agents: Boolean(fileIfPresent(join(home, 'AGENTS.md'))),
    },
    apiKeyNames: names ?? [],
  }
}

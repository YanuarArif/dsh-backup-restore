import { createHash } from 'node:crypto'

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import { BackupError } from './errors.js'

export const FORMAT = 'dsh-backup-restore'
export const FORMAT_VERSION = 1
export const MANIFEST_PATH = 'manifest.json'
export const MAX_ARCHIVE_BYTES = 128 * 1024 * 1024
export const MAX_EXTRACTED_BYTES = 512 * 1024 * 1024
export const MAX_ARCHIVE_FILES = 20_000

const ALLOWED_EXACT = new Set([
  MANIFEST_PATH,
  'history/workspace.json',
  'secrets/credentials.enc.json',
])
const ALLOWED_PREFIXES = [
  'config/',
  'history/sessions/',
  'history/attachments/v1/',
  'plugins/local/',
]

/** Compute a lowercase SHA-256 hex digest. */
export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Validate an archive-relative path before it may participate in ZIP packing or extraction.
 * @param {unknown} value - candidate archive path.
 * @returns {string} the validated path.
 */
export function assertSafeArchivePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 1024 || value.startsWith('/') || value.includes('\\') || value.includes('\0') || /^[A-Za-z]:/.test(value)) {
    throw new BackupError('invalid-archive', 'The backup contains an unsafe file path.')
  }
  const parts = value.split('/')
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    throw new BackupError('invalid-archive', 'The backup contains an unsafe file path.')
  }
  return value
}

/**
 * Validate that an archive path belongs to a namespace this plugin understands.
 * @param {string} value - safe archive-relative path.
 */
function assertAllowedArchivePath(value) {
  assertSafeArchivePath(value)
  if (ALLOWED_EXACT.has(value)) return
  if (ALLOWED_PREFIXES.some(prefix => value.startsWith(prefix))) return
  throw new BackupError('invalid-archive', 'The backup contains a file this plugin does not restore.')
}

/**
 * Build a ZIP archive from files and a manifest. Checksums of every file are written
 * into the manifest, and the archive is bounded in size.
 * @param {Array<{path: string, data: Uint8Array, mtimeMs?: number}>} files - payload entries, without manifest.
 * @param {object} manifest - manifest without checksums.
 * @returns {{archive: Uint8Array, manifest: object}} archive bytes and the complete manifest.
 */
export function packArchive(files, manifest) {
  const checksums = {}
  const zippable = {}
  let totalBytes = 0
  for (const file of files) {
    assertAllowedArchivePath(file.path)
    if (file.path === MANIFEST_PATH) throw new BackupError('invalid-archive', 'The manifest path is reserved.')
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data)
    totalBytes += data.byteLength
    if (totalBytes > MAX_EXTRACTED_BYTES) throw new BackupError('backup-too-large', 'The backup is larger than the 512 MB uncompressed limit.')
    if (Object.hasOwn(zippable, file.path)) throw new BackupError('invalid-archive', `Duplicate archive path: ${file.path}`)
    checksums[file.path] = sha256Hex(data)
    const mtime = Number.isFinite(file.mtimeMs) ? new Date(file.mtimeMs) : new Date()
    zippable[file.path] = [data, { mtime, level: /^(history\/sessions|history\/attachments)\//.test(file.path) ? 0 : 6 }]
  }
  if (files.length + 1 > MAX_ARCHIVE_FILES) throw new BackupError('backup-too-large', 'The backup contains too many files.')

  const completeManifest = { ...manifest, checksums }
  const manifestBytes = strToU8(JSON.stringify(completeManifest, null, 2))
  zippable[MANIFEST_PATH] = [manifestBytes, { mtime: new Date(), level: 6 }]
  let archive
  try {
    archive = zipSync(zippable, { level: 1 })
  } catch (error) {
    if (error instanceof BackupError) throw error
    throw new BackupError('backup-failed', 'The backup archive could not be created.')
  }
  if (archive.byteLength > MAX_ARCHIVE_BYTES) {
    throw new BackupError('backup-too-large', 'The backup is larger than the 128 MB download limit. Exclude chat history or reduce attachments and try again.')
  }
  return { archive, manifest: completeManifest }
}

/**
 * Read and validate our ZIP archive without writing anything to disk.
 * @param {Uint8Array} archive - ZIP bytes.
 * @returns {{manifest: object, entries: Map<string, Uint8Array>, mtimes: Map<string, number>}} validated manifest, entries, and ZIP timestamps.
 */
export function unpackArchive(archive) {
  if (!(archive instanceof Uint8Array)) throw new BackupError('invalid-archive', 'The backup file could not be read.')
  if (archive.byteLength === 0 || archive.byteLength > MAX_ARCHIVE_BYTES) {
    throw new BackupError('backup-too-large', 'The backup file is empty or larger than the 128 MB limit.')
  }
  let fileCount = 0
  let totalBytes = 0
  let unzipped
  const mtimes = new Map()
  try {
    unzipped = unzipSync(archive, {
      filter(info) {
        fileCount += 1
        if (fileCount > MAX_ARCHIVE_FILES) throw new BackupError('archive-too-large', 'The backup contains too many files.')
        if (!Number.isSafeInteger(info.originalSize) || info.originalSize < 0) throw new BackupError('invalid-archive', 'The backup contains an invalid file size.')
        totalBytes += info.originalSize
        if (totalBytes > MAX_EXTRACTED_BYTES) throw new BackupError('archive-too-large', 'The backup expands beyond the 512 MB limit.')
        mtimes.set(info.name, info.mtime instanceof Date ? info.mtime.getTime() : Date.now())
        return true
      },
    })
  } catch (error) {
    if (error instanceof BackupError) throw error
    throw new BackupError('invalid-archive', 'This is not a valid DSH backup archive.')
  }

  const entries = new Map()
  for (const [name, data] of Object.entries(unzipped)) {
    try {
      assertAllowedArchivePath(name)
    } catch {
      throw new BackupError('invalid-archive', 'The backup contains an unsafe or unknown file.')
    }
    entries.set(name, data)
  }

  const manifestBytes = entries.get(MANIFEST_PATH)
  if (!manifestBytes) throw new BackupError('invalid-archive', 'The backup manifest is missing.')
  let manifest
  try {
    manifest = JSON.parse(strFromU8(manifestBytes))
  } catch {
    throw new BackupError('invalid-archive', 'The backup manifest is not valid JSON.')
  }
  validateManifest(manifest)
  const checksums = manifest.checksums
  for (const name of Object.keys(checksums)) {
    assertAllowedArchivePath(name)
    if (name === MANIFEST_PATH) throw new BackupError('invalid-archive', 'The manifest cannot contain a checksum of itself.')
    if (!entries.has(name)) throw new BackupError('checksum-mismatch', 'The backup is incomplete or damaged.')
  }
  for (const [name, data] of entries) {
    if (name === MANIFEST_PATH) continue
    if (!Object.hasOwn(checksums, name)) throw new BackupError('invalid-archive', 'The backup contains an unlisted file.')
    if (sha256Hex(data) !== checksums[name]) throw new BackupError('checksum-mismatch', 'The backup is damaged or was modified.')
  }
  return { manifest, entries, mtimes }
}

/**
 * Validate the core manifest shape without trusting any value.
 * @param {unknown} manifest - parsed JSON.
 */
function validateManifest(manifest) {
  const fail = () => {
    throw new BackupError('unsupported-archive', 'This DSH backup manifest is not supported by this version of the plugin.')
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) fail()
  if (manifest.format !== FORMAT) throw new BackupError('invalid-archive', 'This ZIP is not a DSH Backup & Restore archive.')
  if (manifest.formatVersion !== FORMAT_VERSION) fail()
  const { source, includes, counts, config, plugins, checksums } = manifest
  if (!source || typeof source !== 'object' || typeof source.dshVersion !== 'string' || typeof source.profileName !== 'string' || typeof source.platform !== 'string') fail()
  if (!includes || typeof includes !== 'object' || typeof includes.history !== 'boolean' || typeof includes.credentials !== 'boolean') fail()
  if (!counts || typeof counts !== 'object' || !Number.isSafeInteger(counts.sessions) || !Number.isSafeInteger(counts.attachments) || !Number.isSafeInteger(counts.apiKeys)) fail()
  if (!config || typeof config !== 'object' || typeof config.profilePatch !== 'boolean' || typeof config.homePatch !== 'boolean' || typeof config.agents !== 'boolean') fail()
  if (!Array.isArray(plugins)) fail()
  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'object' || typeof plugin.name !== 'string' || typeof plugin.spec !== 'string' || typeof plugin.enabled !== 'boolean' || typeof plugin.source !== 'string') fail()
  }
  if (!checksums || typeof checksums !== 'object' || Array.isArray(checksums)) fail()
}

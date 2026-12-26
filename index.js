import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { MAX_ARCHIVE_BYTES } from './lib/archive.js'
import { createBackupArchive, getBackupInfo, SELF_PACKAGE_NAME } from './lib/backup.js'
import { BackupError } from './lib/errors.js'
import { applyRestore, prepareRestore } from './lib/restore.js'

export const name = 'backup-restore'
export const inject = ['profileContext', 'webServer', 'credentials', 'pluginManager']

const ROUTE_BASE = '/api/backup-restore'
const PREVIEW_TTL_MS = 15 * 60 * 1000
const MAX_JSON_BYTES = 2 * 1024 * 1024
const MAX_PREVIEW_BODY = Math.ceil(MAX_ARCHIVE_BYTES * 4 / 3) + MAX_JSON_BYTES

function readOwnVersion() {
  try {
    return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version || 'unknown'
  } catch {
    return 'unknown'
  }
}

const SELF_VERSION = readOwnVersion()

function sendJson(response, status, value) {
  if (response.writableEnded || response.destroyed) return
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(body)
}

function sendError(response, error, logger) {
  if (error instanceof BackupError) {
    const status = error.code === 'forbidden' ? 403 : ['archive-too-large', 'backup-too-large', 'request-too-large'].includes(error.code) ? 413 : 400
    sendJson(response, status, {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    })
    return
  }
  try {
    logger.warn('backup-restore: an operation failed')
    logger.warn(error)
  } catch {}
  sendJson(response, 500, { ok: false, error: { code: 'internal-error', message: 'The backup operation failed unexpectedly.' } })
}

async function readBody(request, maxBytes) {
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > maxBytes) throw new BackupError('request-too-large', 'The request is too large for the in-browser restore path.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  const contentType = String(request.headers['content-type'] || '')
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new BackupError('invalid-request', 'The request must be JSON.')
  }
  const body = await readBody(request, maxBytes)
  if (body.length === 0) throw new BackupError('invalid-request', 'The JSON body is empty.')
  try {
    const value = JSON.parse(body.toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object')
    return value
  } catch {
    throw new BackupError('invalid-request', 'The JSON body is invalid.')
  }
}

function boolOption(value, fallback, name) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new BackupError('invalid-request', `${name} must be true or false.`)
  return value
}

function ownerOnly(response, peer) {
  if (peer?.principal?.kind !== 'owner') {
    sendJson(response, 403, { ok: false, error: { code: 'forbidden', message: 'Backup & Restore is available only to the local owner of this DSH instance.' } })
    return false
  }
  return true
}

function dshVersionOf(profileContext) {
  if (typeof profileContext.runtimeVersion === 'string' && profileContext.runtimeVersion.trim().length > 0) return profileContext.runtimeVersion
  try {
    return JSON.parse(readFileSync(join(profileContext.installAnchor, 'package.json'), 'utf8')).version || 'unknown'
  } catch {
    return 'unknown'
  }
}

function runtimeContext(ctx) {
  const profile = ctx.profileContext
  return {
    home: profile.home,
    profileDir: profile.dir,
    patchPath: profile.patchPath || join(profile.dir, 'cordis.patch.yml'),
    dshVersion: dshVersionOf(profile),
    profileName: profile.name,
    platform: process.platform,
    arch: process.arch,
    selfName: SELF_PACKAGE_NAME,
    selfVersion: SELF_VERSION,
  }
}

function backupFilename(createdAt) {
  const stamp = new Date(createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `dsh-backup-${stamp}.zip`
}

/**
 * Mount the Backup & Restore Host endpoints. Every route requires the authenticated
 * local owner; credentials are decrypted only in memory and never logged.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  const prepared = new Map()

  const sweep = () => {
    const now = Date.now()
    for (const [token, entry] of prepared) if (entry.expiresAt <= now) prepared.delete(token)
  }

  const route = (path, handler) => {
    return ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_BASE + path,
      handler: async (request, response, peer) => {
        try {
          if (!ownerOnly(response, peer)) return
          await handler(request, response, peer)
        } catch (error) {
          sendError(response, error, ctx.logger)
        }
      },
    })
  }

  ctx.effect(() => {
    const disposers = [
      route('/info', async (request, response) => {
        if (request.method !== 'GET') {
          response.setHeader('Allow', 'GET')
          sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use GET for this endpoint.' } })
          return
        }
        sendJson(response, 200, { ok: true, ...getBackupInfo(runtimeContext(ctx)) })
      }),
      route('/create', async (request, response) => {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST')
          sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST for this endpoint.' } })
          return
        }
        const body = await readJson(request)
        const includeHistory = boolOption(body.includeHistory, true, 'includeHistory')
        const includeCredentials = boolOption(body.includeCredentials, true, 'includeCredentials')
        const password = typeof body.password === 'string' ? body.password : undefined
        const { archive, manifest } = createBackupArchive({
          ...runtimeContext(ctx),
          includeHistory,
          includeCredentials,
          password,
        })
        const bodyBuffer = Buffer.from(archive)
        const filename = backupFilename(manifest.createdAt)
        response.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': bodyBuffer.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        response.end(bodyBuffer)
      }),
      route('/preview', async (request, response) => {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST')
          sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST for this endpoint.' } })
          return
        }
        sweep()
        const body = await readJson(request, MAX_PREVIEW_BODY)
        if (typeof body.archiveBase64 !== 'string' || body.archiveBase64.length === 0) {
          throw new BackupError('invalid-request', 'Choose a backup file first.')
        }
        if (body.password !== undefined && typeof body.password !== 'string') throw new BackupError('invalid-request', 'The backup password must be text.')
        const archive = Buffer.from(body.archiveBase64, 'base64')
        sweep()
        const { preview, prepared: state } = prepareRestore({
          archive,
          password: body.password,
          context: runtimeContext(ctx),
        })
        const token = randomUUID()
        const expiresAt = Date.now() + PREVIEW_TTL_MS
        prepared.set(token, { prepared: state, expiresAt, applying: false })
        sendJson(response, 200, { ok: true, token, expiresAt, preview })
      }),
      route('/apply', async (request, response) => {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST')
          sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST for this endpoint.' } })
          return
        }
        sweep()
        const body = await readJson(request)
        if (typeof body.token !== 'string') throw new BackupError('invalid-request', 'The preview token is missing.')
        const entry = prepared.get(body.token)
        if (!entry) throw new BackupError('preview-expired', 'This backup preview has expired. Select the backup file again and review it once more.')
        if (entry.applying) throw new BackupError('restore-in-progress', 'A restore is already in progress.')
        entry.applying = true
        const includeHistory = boolOption(body.includeHistory, entry.prepared.manifest.includes.history, 'includeHistory')
        const includeCredentials = boolOption(body.includeCredentials, entry.prepared.refs !== null && entry.prepared.apiKeyNames.length > 0, 'includeCredentials')
        try {
          const result = await applyRestore({
            prepared: entry.prepared,
            options: { includeHistory, includeCredentials },
            context: runtimeContext(ctx),
            services: { credentials: ctx.credentials, pluginManager: ctx.pluginManager },
          })
          sendJson(response, 200, result)
        } finally {
          prepared.delete(body.token)
        }
      }),
      route('/cancel', async (request, response) => {
        if (request.method !== 'POST') {
          response.setHeader('Allow', 'POST')
          sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Use POST for this endpoint.' } })
          return
        }
        const body = await readJson(request)
        if (typeof body.token === 'string') prepared.delete(body.token)
        sendJson(response, 200, { ok: true })
      }),
    ]
    return () => {
      for (const dispose of disposers) dispose()
      prepared.clear()
    }
  }, 'backup-restore: guarded host routes')
}

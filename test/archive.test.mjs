import assert from 'node:assert/strict'
import test from 'node:test'

import { strToU8, unzipSync, zipSync } from 'fflate'

import { FORMAT, FORMAT_VERSION, MANIFEST_PATH, packArchive, sha256Hex, unpackArchive } from '../lib/archive.js'

function manifest(overrides = {}) {
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    createdAt: '2026-12-26T00:00:00.000Z',
    generator: { name: 'dsh-backup-restore', version: '1.0.0' },
    source: { dshVersion: '0.4.0-alpha.1', profileName: 'desktop', platform: 'win32', arch: 'x64' },
    includes: { config: true, history: false, credentials: false },
    config: { profilePatch: true, homePatch: false, agents: false },
    plugins: [],
    warnings: [],
    counts: { sessions: 0, sessionFiles: 0, sessionBytes: 0, attachments: 0, attachmentBytes: 0, apiKeys: 0 },
    credentials: null,
    workspace: { included: false },
    ...overrides,
  }
}

test('archives round-trip entries, checksums, and timestamps', () => {
  const mtimeMs = 1_700_000_000_000
  const { archive, manifest: complete } = packArchive([
    { path: 'config/profile.cordis.patch.yml', data: strToU8('- id: demo\n'), mtimeMs },
    { path: 'history/sessions/--D-demo--/session-a/session.v4.jsonl.zstd', data: new Uint8Array([1, 2, 3, 4]), mtimeMs },
  ], manifest())
  assert.equal(complete.checksums['config/profile.cordis.patch.yml'], sha256Hex(strToU8('- id: demo\n')))
  const unpacked = unpackArchive(archive)
  assert.equal(unpacked.manifest.format, FORMAT)
  assert.equal(Buffer.from(unpacked.entries.get('config/profile.cordis.patch.yml')).toString(), '- id: demo\n')
  assert.deepEqual([...unpacked.entries.get('history/sessions/--D-demo--/session-a/session.v4.jsonl.zstd')], [1, 2, 3, 4])
  assert.equal(Math.abs(unpacked.mtimes.get('config/profile.cordis.patch.yml') - mtimeMs) < 3000, true)
})

test('unsafe archive paths are refused before packing', () => {
  for (const path of ['../escape', '/absolute', 'C:/absolute', 'a\\b', 'a//b', 'a/../b', './a']) {
    assert.throws(() => packArchive([{ path, data: strToU8('x') }], manifest()), /unsafe file path/)
  }
})

test('tampered or incomplete archives are detected', () => {
  const { archive } = packArchive([
    { path: 'config/profile.cordis.patch.yml', data: strToU8('- id: demo\n') },
  ], manifest())
  const entries = unzipSync(archive)
  const tampered = { ...entries, 'config/profile.cordis.patch.yml': strToU8('- id: evil\n') }
  assert.throws(() => unpackArchive(zipSync(tampered)), error => error.code === 'checksum-mismatch')
  const missing = { ...entries }
  delete missing['config/profile.cordis.patch.yml']
  assert.throws(() => unpackArchive(zipSync(missing)), /incomplete or damaged/)
  const unlisted = { ...entries, 'config/extra.txt': strToU8('extra') }
  assert.throws(() => unpackArchive(zipSync(unlisted)), error => error.code === 'checksum-mismatch' || error.code === 'invalid-archive')
  assert.throws(() => unpackArchive(new Uint8Array([1, 2, 3])), error => error.code === 'invalid-archive')
})

test('non-backup archives and unsupported versions are refused', () => {
  const notOurs = zipSync({ 'readme.txt': strToU8('hello') })
  assert.throws(() => unpackArchive(notOurs), error => error.code === 'invalid-archive')
  const { archive } = packArchive([], manifest({ formatVersion: 99 }))
  assert.throws(() => unpackArchive(archive), error => error.code === 'unsupported-archive')
})

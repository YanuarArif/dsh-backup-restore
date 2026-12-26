import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { unpackArchive } from '../lib/archive.js'
import { createBackupArchive, getBackupInfo, SELF_PACKAGE_NAME } from '../lib/backup.js'
import { applyRestore, mergeWorkspaceRegistry, prepareRestore } from '../lib/restore.js'

function write(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
}

function workspaceDocument(id, title, sessionId) {
  return {
    unit: { name: 'workspace', version: 3 },
    global: {
      initialized: true,
      defaultWorkspaceId: id,
      workspaceIds: [id],
      archivedSessionIds: [],
      pinnedSessionIds: [],
    },
    tables: {
      workspaces: {
        [id]: { title, defaultEnvironmentId: `env-${id}`, sessionIds: [sessionId], createdAt: 1, updatedAt: 2 },
      },
      environments: {
        [`env-${id}`]: { resources: [{ kind: 'directory', path: `D:/demo/${id}` }], createdAt: 1, updatedAt: 2 },
      },
    },
  }
}

function makeSource(root) {
  const home = join(root, 'source', 'home')
  const profileDir = join(home, 'profiles', 'desktop')
  const localSource = join(root, 'source', 'workspace', 'demo-local')
  write(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    dependencies: {
      'demo-remote': '^1.2.3',
      'demo-local': `link:${localSource.replaceAll('\\', '/')}`,
    },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'demo-remote', 'demo-local'] } },
  }, null, 2))
  write(join(profileDir, 'node_modules', 'demo-remote', 'package.json'), JSON.stringify({ name: 'demo-remote', version: '1.2.3' }))
  write(join(localSource, 'package.json'), JSON.stringify({ name: 'demo-local', version: '0.2.0' }))
  write(join(localSource, 'index.js'), 'export function apply() {}\n')
  write(join(localSource, 'node_modules', 'not-included.txt'), 'secret from dependency tree')
  write(join(localSource, '.git', 'config'), 'not included')
  write(join(profileDir, 'cordis.patch.yml'), '# profile patch\n- id: demo\n')
  write(join(home, 'cordis.patch.yml'), '# home patch\n')
  write(join(home, 'AGENTS.md'), '# Personal instructions\n')
  write(join(home, '.credentials.yaml'), [
    'version: 1',
    'refs:',
    '  DEMO_API_KEY: sk-demo-secret-123',
    '  GITHUB_MCP_TOKEN: gho_demo_secret',
    'records:',
    '  demo-login/default:',
    '    kind: grant',
    '    payload:',
    '      token: grant-token-must-not-enter-backup',
    '',
  ].join('\n'))
  const sessionRel = '--D-demo--/session-a/session.v4.jsonl.zstd'
  write(join(home, 'sessions', ...sessionRel.split('/')), Buffer.from('session-one'))
  write(join(home, 'attachments', 'v1', 'objects', 'aa', 'abc'), Buffer.from('image-bytes'))
  write(join(home, 'storages', 'workspace.json'), JSON.stringify(workspaceDocument('w1', 'Source workspace', 's1'), null, 2))
  return { home, profileDir, patchPath: join(profileDir, 'cordis.patch.yml'), localSource, sessionRel }
}

function makeTarget(root) {
  const home = join(root, 'target', 'home')
  const profileDir = join(home, 'profiles', 'desktop')
  write(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
  }, null, 2))
  write(join(profileDir, 'cordis.patch.yml'), '# target patch\n')
  write(join(home, '.credentials.yaml'), 'version: 1\nrefs:\n  EXISTING_API_KEY: existing-secret\nrecords: {}\n')
  write(join(home, 'sessions', '--D-demo--', 'session-a', 'session.v4.jsonl.zstd'), Buffer.from('target-existing'))
  write(join(home, 'storages', 'workspace.json'), JSON.stringify(workspaceDocument('tw1', 'Target workspace', 'ts1'), null, 2))
  return {
    home,
    profileDir,
    patchPath: join(profileDir, 'cordis.patch.yml'),
    context: {
      home,
      profileDir,
      patchPath: join(profileDir, 'cordis.patch.yml'),
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      platform: process.platform,
      arch: process.arch,
      selfName: SELF_PACKAGE_NAME,
      selfVersion: '1.0.0',
    },
  }
}

function fakePluginManager() {
  const installed = []
  const installs = []
  const enabled = []
  return {
    installed,
    installs,
    enabled,
    async listBundles() {
      return installed.slice()
    },
    async installBundle(spec, options) {
      installs.push({ spec, options })
      let name
      let version
      if (existsSync(spec)) {
        const pkg = JSON.parse(readFileSync(join(spec, 'package.json'), 'utf8'))
        name = pkg.name
        version = pkg.version
      } else {
        const at = spec.lastIndexOf('@')
        name = spec.slice(0, at)
        version = spec.slice(at + 1)
      }
      installed.push({ name, version, installed: true, enabled: options?.enabled !== false })
      return { changed: true, application: 'applied' }
    },
    async setBundleEnabled(name, value) {
      enabled.push({ name, value })
      return { application: 'applied' }
    },
  }
}

test('backup includes config, history, local plugins, and encrypted API keys only', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-backup-test-'))
  try {
    const source = makeSource(root)
    assert.throws(() => createBackupArchive({
      ...source,
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      includeCredentials: true,
      password: '123',
    }), error => error.code === 'password-too-short')

    const { archive, manifest } = createBackupArchive({
      ...source,
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      selfVersion: '1.0.0',
      includeHistory: true,
      includeCredentials: true,
      password: '1234',
      now: 1_700_000_000_000,
    })
    assert.equal(manifest.includes.history, true)
    assert.equal(manifest.includes.credentials, true)
    assert.equal(manifest.credentials.count, 2)
    assert.equal(manifest.counts.sessions, 1)
    assert.equal(manifest.counts.attachments, 1)
    assert.equal(manifest.counts.apiKeys, 2)
    assert.equal(manifest.counts.localPlugins, 1)
    assert.equal(manifest.config.profilePatch, true)
    assert.equal(manifest.config.homePatch, true)
    assert.equal(manifest.config.agents, true)
    assert.deepEqual(manifest.plugins.map(plugin => [plugin.name, plugin.source]), [['demo-remote', 'registry'], ['demo-local', 'local']])

    const unpacked = unpackArchive(archive)
    assert.equal(unpacked.entries.has('secrets/credentials.enc.json'), true)
    assert.equal(unpacked.entries.has('history/workspace.json'), true)
    assert.equal(unpacked.entries.has('plugins/local/demo-local/index.js'), true)
    assert.equal(unpacked.entries.has('plugins/local/demo-local/node_modules/not-included.txt'), false)
    assert.equal(unpacked.entries.has('plugins/local/demo-local/.git/config'), false)
    for (const [name, data] of unpacked.entries) {
      if (name === 'secrets/credentials.enc.json') continue
      const text = Buffer.from(data).toString('latin1')
      assert.equal(text.includes('sk-demo-secret-123'), false, `${name} must not contain an API key`)
      assert.equal(text.includes('gho_demo_secret'), false, `${name} must not contain a token`)
      assert.equal(text.includes('grant-token-must-not-enter-backup'), false, `${name} must not contain a grant`)
    }
    assert.equal(Buffer.from(unpacked.entries.get('secrets/credentials.enc.json')).toString('utf8').includes('sk-demo-secret'), false)

    const info = getBackupInfo({ ...source, dshVersion: '0.4.0-alpha.1', profileName: 'desktop' })
    assert.equal(info.counts.sessions, 1)
    assert.equal(info.counts.attachments, 1)
    assert.equal(info.counts.apiKeys, 2)
    assert.equal(info.counts.localPlugins, 1)
    assert.deepEqual(info.apiKeyNames.sort(), ['DEMO_API_KEY', 'GITHUB_MCP_TOKEN'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('preview requires the right PIN before any restore, and rollback merges safely', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-backup-restore-test-'))
  try {
    const source = makeSource(root)
    const target = makeTarget(root)
    const { archive } = createBackupArchive({
      ...source,
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      includeHistory: true,
      includeCredentials: true,
      password: '1234',
      now: 1_700_000_000_000,
    })
    assert.throws(() => prepareRestore({ archive, context: target.context }), error => error.code === 'password-required')
    assert.throws(() => prepareRestore({ archive, password: '0000', context: target.context }), error => error.code === 'bad-password')

    const { preview, prepared } = prepareRestore({ archive, password: '1234', context: target.context })
    assert.equal(preview.hasCredentials, true)
    assert.equal(preview.hasHistory, true)
    assert.deepEqual(preview.apiKeyNames, ['DEMO_API_KEY', 'GITHUB_MCP_TOKEN'])
    assert.ok(preview.warnings.some(message => /Workspace entries/.test(message)))

    const credentials = { set: [] }
    const services = {
      credentials: { async set(name, value) { credentials.set.push({ name, value }) } },
      pluginManager: fakePluginManager(),
    }
    const result = await applyRestore({
      prepared,
      options: { includeHistory: true, includeCredentials: true },
      context: target.context,
      services,
      now: 1_700_000_100_000,
    })
    assert.equal(result.ok, true)
    assert.equal(result.restartRequired, true)
    assert.equal(existsSync(result.rollbackBackup), true)
    assert.deepEqual(result.credentials, { restored: 2, names: ['DEMO_API_KEY', 'GITHUB_MCP_TOKEN'] })
    assert.deepEqual(credentials.set, [
      { name: 'DEMO_API_KEY', value: 'sk-demo-secret-123' },
      { name: 'GITHUB_MCP_TOKEN', value: 'gho_demo_secret' },
    ])
    assert.deepEqual(services.pluginManager.installs.map(item => item.spec), ['demo-remote@1.2.3', join(target.home, 'local-plugins', 'demo-local')])
    assert.deepEqual(services.pluginManager.installs[0].options, { enabled: true, saveExact: true })
    const localInstalled = services.pluginManager.installs[1].spec
    assert.equal(existsSync(join(localInstalled, 'index.js')), true)
    assert.equal(existsSync(join(localInstalled, 'node_modules')), false)
    assert.equal(existsSync(join(localInstalled, '.git')), false)
    assert.equal(result.plugins.filter(plugin => plugin.status === 'installed').length, 2)

    assert.equal(readFileSync(join(target.home, 'sessions', '--D-demo--', 'session-a', 'session.v4.jsonl.zstd'), 'utf8'), 'target-existing')
    assert.equal(result.history.sessionsCopied, 0)
    assert.equal(result.history.sessionsSkipped, 1)
    assert.equal(result.history.attachmentsCopied, 1)
    assert.deepEqual(readFileSync(join(target.home, 'attachments', 'v1', 'objects', 'aa', 'abc')), Buffer.from('image-bytes'))
    assert.equal(result.history.workspacesAdded, 1)
    const merged = JSON.parse(readFileSync(join(target.home, 'storages', 'workspace.json'), 'utf8'))
    assert.deepEqual(Object.keys(merged.tables.workspaces).sort(), ['tw1', 'w1'])
    assert.equal(merged.global.defaultWorkspaceId, 'tw1')
    assert.deepEqual(merged.global.workspaceIds.sort(), ['tw1', 'w1'])
    assert.deepEqual(readFileSync(target.patchPath, 'utf8'), '# profile patch\n- id: demo\n')
    assert.deepEqual(readFileSync(join(target.home, 'cordis.patch.yml'), 'utf8'), '# home patch\n')
    assert.deepEqual(readFileSync(join(target.home, 'AGENTS.md'), 'utf8'), '# Personal instructions\n')

    // The rollback archive must be valid, hold the pre-restore state, and keep target API keys encrypted.
    const rollback = prepareRestore({ archive: new Uint8Array(readFileSync(result.rollbackBackup)), password: '1234', context: target.context })
    assert.deepEqual(rollback.preview.apiKeyNames, ['EXISTING_API_KEY'])
    const rollbackConfig = Buffer.from(rollback.prepared.entries.get('config/profile.cordis.patch.yml')).toString('utf8')
    assert.equal(rollbackConfig, '# target patch\n')
    const rollbackSession = Buffer.from(rollback.prepared.entries.get('history/sessions/--D-demo--/session-a/session.v4.jsonl.zstd')).toString('utf8')
    assert.equal(rollbackSession, 'target-existing')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('history and credentials can be skipped without blocking configuration restore', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-backup-options-test-'))
  try {
    const source = makeSource(root)
    const target = makeTarget(root)
    const { archive } = createBackupArchive({
      ...source,
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      includeHistory: true,
      includeCredentials: true,
      password: '1234',
      now: 1_700_000_000_000,
    })
    const { prepared } = prepareRestore({ archive, password: '1234', context: target.context })
    const credentials = { set: [] }
    const services = {
      credentials: { async set(name, value) { credentials.set.push({ name, value }) } },
      pluginManager: fakePluginManager(),
    }
    const result = await applyRestore({
      prepared,
      options: { includeHistory: false, includeCredentials: false },
      context: target.context,
      services,
      now: 1_700_000_200_000,
    })
    assert.equal(result.history, null)
    assert.equal(result.credentials, null)
    assert.equal(credentials.set.length, 0)
    assert.equal(result.config.profilePatch, true)
    assert.equal(readFileSync(join(target.home, 'sessions', '--D-demo--', 'session-a', 'session.v4.jsonl.zstd'), 'utf8'), 'target-existing')
    const workspace = JSON.parse(readFileSync(join(target.home, 'storages', 'workspace.json'), 'utf8'))
    assert.deepEqual(Object.keys(workspace.tables.workspaces), ['tw1'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an archive without API keys needs no password and fresh targets receive the workspace registry', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-backup-nocreds-test-'))
  try {
    const source = makeSource(root)
    const target = makeTarget(root)
    rmSync(join(target.home, 'storages', 'workspace.json'), { force: true })
    const { archive, manifest } = createBackupArchive({
      ...source,
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      includeHistory: true,
      includeCredentials: false,
      now: 1_700_000_000_000,
    })
    assert.equal(manifest.includes.credentials, false)
    assert.equal(manifest.counts.apiKeys, 0)
    const { preview, prepared } = prepareRestore({ archive, context: target.context })
    assert.equal(preview.hasCredentials, false)
    const services = {
      credentials: { async set() { throw new Error('must not be called') } },
      pluginManager: fakePluginManager(),
    }
    const result = await applyRestore({
      prepared,
      options: { includeHistory: true, includeCredentials: true },
      context: target.context,
      services,
      now: 1_700_000_300_000,
    })
    assert.equal(result.credentials, null)
    assert.equal(result.history.workspacesAdded, 1)
    const workspace = JSON.parse(readFileSync(join(target.home, 'storages', 'workspace.json'), 'utf8'))
    assert.deepEqual(Object.keys(workspace.tables.workspaces), ['w1'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('preview warns when matching API keys already exist on the target', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-backup-conflict-test-'))
  try {
    const source = makeSource(root)
    const target = makeTarget(root)
    write(join(target.home, '.credentials.yaml'), [
      'version: 1',
      'refs:',
      '  DEMO_API_KEY: existing-demo-key',
      '  EXISTING_API_KEY: existing-secret',
      'records: {}',
      '',
    ].join('\n'))
    const { archive } = createBackupArchive({
      ...source,
      dshVersion: '0.4.0-alpha.1',
      profileName: 'desktop',
      includeHistory: true,
      includeCredentials: true,
      password: '1234',
      now: 1_700_000_000_000,
    })
    const { preview } = prepareRestore({ archive, password: '1234', context: target.context })
    assert.ok(preview.warnings.some(message => /overwrite 1 existing key on this PC: DEMO_API_KEY/.test(message)))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('workspace merge refuses mismatched registry versions', () => {
  const existing = JSON.stringify(workspaceDocument('tw1', 'Target', 'ts1'))
  const backup = new TextEncoder().encode(JSON.stringify({ ...workspaceDocument('w1', 'Source', 's1'), unit: { name: 'workspace', version: 99 } }))
  const merged = mergeWorkspaceRegistry(existing, backup)
  assert.equal(merged.added, 0)
  assert.equal(merged.text, existing)
  assert.match(merged.warning, /version differs/)
})

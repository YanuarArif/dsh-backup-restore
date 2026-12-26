import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('client bundle registers above More and keeps EN/zh dictionaries and references complete', async () => {
  const clientUrl = new URL('../client.js', import.meta.url)
  const source = await readFile(clientUrl, 'utf8')
  let loaded
  globalThis.window = {
    __ModuleLoader__: {
      load(definition) {
        loaded = definition
      },
    },
  }
  await import(clientUrl.href + '?client-test=' + Date.now())
  assert.equal(loaded.id, 'dsh-backup-restore')
  const react = { createElement() {}, useState() {}, useEffect() {}, useRef() {} }
  const plugin = loaded.factory(name => {
    assert.equal(name, 'react')
    return react
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale'])

  const registered = []
  let dictionaries
  const ctx = {
    effect(fn) {
      const result = fn()
      if (result && typeof result.next === 'function') for (const part of result) void part
      else if (typeof result === 'function') void result
      return () => {}
    },
    locale: {
      register(ns, value) {
        assert.equal(ns, 'backupRestore')
        dictionaries = value
        return () => {}
      },
      bind(ns) {
        assert.equal(ns, 'backupRestore')
        return key => dictionaries.en[key] ?? key
      },
    },
    slots: {
      inject(slot, callback) {
        assert.ok(slot === 'main' || slot === 'sidebar.panellist')
        return callback()
      },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  const main = registered.find(item => item.options.name === 'main')
  const sidebar = registered.find(item => item.options.name === 'sidebar.panellist')
  assert.equal(main.options.key, 'backup-restore')
  assert.equal(sidebar.options.id, 'backup-restore')
  assert.equal(sidebar.options.order, 40)
  assert.equal(sidebar.options.label(), 'Backup & Restore')

  const enKeys = Object.keys(dictionaries.en).sort()
  const zhKeys = Object.keys(dictionaries.zh).sort()
  assert.deepEqual(zhKeys, enKeys)
  for (const key of enKeys) {
    const placeholders = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    assert.deepEqual(placeholders(dictionaries.zh[key]), placeholders(dictionaries.en[key]), `placeholders for ${key}`)
  }

  const used = new Set([...source.matchAll(/(?<![A-Za-z0-9_])t\('([^']+)'/g)].map(match => match[1]))
  for (const dynamic of ['backup.working', 'backup.submit', 'restore.reviewing', 'restore.review', 'restore.applying', 'restore.apply']) used.add(dynamic)
  for (const key of used) {
    assert.ok(Object.hasOwn(dictionaries.en, key), `missing EN key: ${key}`)
    assert.ok(Object.hasOwn(dictionaries.zh, key), `missing zh key: ${key}`)
  }

  const css = source.slice(source.indexOf('const CSS = `') + 13, source.indexOf('`\n\n    function formatBytes'))
  assert.equal(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(css), false, 'CSS must use host theme tokens, not literal colors')
  assert.match(css, /data-platform='darwin'/)
  assert.match(css, /--dsh-frame-top-clearance/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  let definition = null
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
  }, { filename: 'client.js' })
  return definition
}

test('client artifact registers the package id and loads its factory', () => {
  const definition = loadClient()
  assert.equal(definition.id, '@local/dsh-tvkuai-upload')
  assert.equal(typeof definition.factory, 'function')
  const react = { createElement() { return null }, Fragment: 'Fragment' }
  const plugin = definition.factory(name => {
    assert.equal(name, 'react')
    return react
  })
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale'])
  assert.equal(typeof plugin.apply, 'function')
})

test('both locales contain identical keys and interpolation placeholders', () => {
  const react = { createElement() { return null }, Fragment: 'Fragment' }
  const plugin = loadClient().factory(() => react)
  const { zh, en } = plugin.__test.dictionaries
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) {
    assert.equal(typeof zh[key], 'string', 'zh ' + key)
    assert.equal(typeof en[key], 'string', 'en ' + key)
    const placeholders = text => [...text.matchAll(/\{([a-zA-Z]+)\}/g)].map(match => match[1]).sort()
    assert.deepEqual(placeholders(zh[key]), placeholders(en[key]), 'placeholders ' + key)
  }
})

test('client registers both root-level seats and bilingual locale', () => {
  const react = { createElement() { return null }, Fragment: 'Fragment' }
  const plugin = loadClient().factory(() => react)
  const registrations = []
  const locales = []
  const disposers = []
  const ctx = {
    effect(effect) { const dispose = effect(); if (typeof dispose === 'function') disposers.push(dispose) },
    locale: { register(ns, dictionaries) { locales.push([ns, dictionaries]); return () => {} } },
    slots: {
      inject(owner, callback) { assert.ok(['sidebar.footer.action', 'shell.overlay'].includes(owner)); return callback() },
      register(options, component) { registrations.push([options, component]); return () => {} },
    },
  }
  plugin.apply(ctx)
  assert.equal(locales.length, 1)
  assert.equal(locales[0][0], 'tvkuaiUpload')
  assert.ok(locales[0][1].zh && locales[0][1].en)
  assert.deepEqual(registrations.map(([options]) => [options.name, options.id, options.locale]), [
    ['sidebar.footer.action', '@local/dsh-tvkuai-upload', 'tvkuaiUpload'],
    ['shell.overlay', '@local/dsh-tvkuai-upload/panel', 'tvkuaiUpload'],
  ])
  assert.equal(disposers.length, 3)
})

test('size formatter and APK check drive the visible labels', () => {
  const react = { createElement() { return null }, Fragment: 'Fragment' }
  const { formatBytes, isApkName } = loadClient().factory(() => react).__test
  assert.equal(formatBytes(49027835), '46.8 MiB')
  assert.equal(formatBytes(1024), '1.00 KiB')
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(Number.NaN), '')
  assert.equal(isApkName('tv-mpv.APK'), true)
  assert.equal(isApkName('tv-mpv.apk.txt'), false)
  assert.equal(isApkName(null), false)
})

test('client sends the explicit file size for the Desktop streaming bridge and calls it sending', () => {
  assert.match(source, /setRequestHeader\('X-TVKuai-File-Size', String\(file\.size\)\)/)
  assert.match(source, /'upload\.failedTitle': '发送失败'/)
  assert.match(source, /'upload\.successTitle': '发送成功'/)
  assert.ok(!source.includes("'upload.failedTitle': '上传失败'"))
})

test('client CSS stays on host theme tokens and avoids literal colours', () => {
  const colors = source.match(/(?:#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black|red|blue|green)\b)\s*[;})]/g) ?? []
  assert.deepEqual(colors, [])
  assert.ok(!source.includes('@deepseek-ai/dsh-client-ui-primitives'))
  assert.ok(!source.includes('document.body'))
})

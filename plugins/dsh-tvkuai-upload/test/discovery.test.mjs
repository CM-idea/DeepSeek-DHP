import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveHostAddresses } from '../lib/tvkuai.js'
import {
  knownReceiversFile,
  loadKnownReceivers,
  mergeKnownReceivers,
  normaliseKnownReceivers,
  saveKnownReceivers,
} from '../lib/known-receivers.js'
test('remembered receiver hostnames resolve across a routed subnet change', async () => {
  const addresses = await resolveHostAddresses('localhost', { timeoutMs: 1000 })
  assert.ok(addresses.includes('127.0.0.1'), JSON.stringify(addresses))
  assert.deepEqual(await resolveHostAddresses('', { timeoutMs: 50 }), [])
})

test('known receiver file lives under the DSH home and round-trips names and addresses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvkuai-known-'))
  try {
    const file = knownReceiversFile({ DSH_HOME: dir }, 'C:\\Users\\nobody')
    assert.equal(file, path.join(dir, 'storages', 'dsh-tvkuai-upload', 'known-receivers.json'))
    assert.deepEqual(await loadKnownReceivers(file), [])
    const initial = [{ name: 'DBX5S-Pro', hostname: 'DBX5S-Pro.lan', address: '10.0.2.232' }]
    await saveKnownReceivers(file, initial)
    assert.deepEqual(await loadKnownReceivers(file), initial)
    assert.deepEqual(normaliseKnownReceivers({ devices: [{ name: 'x', extra: 'ignored' }, null, { nope: 1 }] }), [
      { name: 'x', hostname: null, address: null },
    ])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a remembered hostname updates its address when DHCP moves the projector', () => {
  const previous = [{ name: 'DBX5S-Pro', hostname: 'DBX5S-Pro.lan', address: '10.0.0.183' }]
  const discovered = [{ name: 'DBX5S-Pro', hostname: 'DBX5S-Pro.lan', address: '10.0.2.232' }]
  const merged = mergeKnownReceivers(previous, discovered)
  assert.equal(merged.length, 1)
  assert.equal(merged[0].address, '10.0.2.232')
  assert.equal(merged[0].hostname, 'DBX5S-Pro.lan')
  assert.equal(merged[0].name, 'DBX5S-Pro')
})

test('known file is optional and malformed state is ignored safely', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tvkuai-known-bad-'))
  try {
    const file = path.join(dir, 'known-receivers.json')
    fs.writeFileSync(file, '{not-json', 'utf8')
    assert.deepEqual(await loadKnownReceivers(file), [])
    assert.deepEqual(await loadKnownReceivers(path.join(dir, 'missing.json')), [])
    assert.deepEqual(normaliseKnownReceivers(null), [])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

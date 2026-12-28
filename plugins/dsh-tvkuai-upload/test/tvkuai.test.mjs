import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import {
  FILE_SIZE_HEADER,
  TvkuaiError,
  candidateAddressesFromInterfaces,
  declaredUploadSize,
  enrichDeviceName,
  ipv4ToInt,
  normaliseApkName,
  probeProjector,
  scanAddresses,
  uploadToProjector,
} from '../lib/tvkuai.js'
import { apply } from '../index.js'

const receiverPage = '<!doctype html><title>快传助手远程推送</title>'
  + '<form action="/upload" id="demo-upload" method="post"><input name="file1" type="file"></form>'

async function listen(handler) {
  const server = http.createServer(handler)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return { server, port: server.address().port }
}

async function close(server) {
  await new Promise(resolve => server.close(resolve))
}

test('private /24 candidates exclude self, network and broadcast', () => {
  const found = candidateAddressesFromInterfaces({
    Ethernet: [{ address: '10.0.0.219', netmask: '255.255.255.0', family: 'IPv4', internal: false }],
    Loopback: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
  })
  assert.equal(found.length, 253) // 254 usable hosts, minus this computer
  assert.equal(found[0], '10.0.0.1')
  assert.equal(found.at(-1), '10.0.0.254')
  assert.ok(found.includes('10.0.0.232'))
  assert.ok(!found.includes('10.0.0.219'))
  assert.ok(!found.includes('10.0.0.0'))
  assert.ok(!found.includes('10.0.0.255'))
})

test('smaller subnet is enumerated exactly and public interfaces are ignored', () => {
  const found = candidateAddressesFromInterfaces({
    'Wi-Fi': [{ address: '192.168.10.130', netmask: '255.255.255.128', family: 4, internal: false }],
    Public: [{ address: '8.8.8.8', netmask: '255.255.255.0', family: 'IPv4', internal: false }],
  })
  assert.equal(found.length, 125) // 126 usable hosts, minus this computer
  assert.equal(found[0], '192.168.10.129')
  assert.equal(found.at(-1), '192.168.10.254')
})

test('probe accepts the real 快传助手 receiver page and rejects other services', async () => {
  const good = await listen((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(receiverPage)
  })
  try {
    const found = await probeProjector('127.0.0.1', { port: good.port, timeoutMs: 600 })
    assert.ok(found)
    assert.equal(found.address, '127.0.0.1')
    assert.equal(found.port, good.port)
  } finally {
    await close(good.server)
  }

  const other = await listen((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('<title>Another service on port 1111</title>')
  })
  try {
    assert.equal(await probeProjector('127.0.0.1', { port: other.port, timeoutMs: 600 }), null)
  } finally {
    await close(other.server)
  }
})

test('unreachable addresses return null without throwing', async () => {
  const probe = await listen((req, res) => res.end())
  const unused = probe.port
  await close(probe.server)
  assert.equal(await probeProjector('127.0.0.1', { port: unused, timeoutMs: 250 }), null)
})

test('scan returns only responding receivers', async () => {
  const server = await listen((req, res) => res.end(receiverPage))
  try {
    const found = await scanAddresses(['127.0.0.1'], { port: server.port, timeoutMs: 500 })
    assert.equal(found.length, 1)
    assert.equal(found[0].address, '127.0.0.1')
  } finally {
    await close(server.server)
  }
})

test('friendly device name comes from reverse DNS but is optional', async () => {
  const named = await listen((req, res) => res.end(receiverPage))
  try {
    const device = await probeProjector('127.0.0.1', { port: named.port, timeoutMs: 600 })
    const enriched = await enrichDeviceName(device)
    assert.ok(enriched.name === null || (typeof enriched.name === 'string' && enriched.name.length > 0))
  } finally {
    await close(named.server)
  }
})

test('APK filename is decoded, basename-only and validated', () => {
  assert.equal(normaliseApkName(encodeURIComponent('测试 安装包.APK')), '测试 安装包.APK')
  assert.equal(normaliseApkName(encodeURIComponent('..\\some\\folder\\app.apk')), 'app.apk')
  assert.throws(() => normaliseApkName(encodeURIComponent('notes.txt')), error => {
    assert.ok(error instanceof TvkuaiError)
    assert.equal(error.code, 'not-apk')
    assert.equal(error.status, 415)
    return true
  })
  assert.throws(() => normaliseApkName('%E0%A4%A'), error => error instanceof TvkuaiError && error.code === 'bad-file-name')
  assert.throws(() => normaliseApkName(encodeURIComponent('bad\nname.apk')), error => error.code === 'bad-file-name')
})

test('explicit file size header works when the Desktop streaming bridge drops content-length', () => {
  assert.equal(declaredUploadSize({ [FILE_SIZE_HEADER]: '1500000' }), 1_500_000)
  assert.equal(declaredUploadSize({ 'content-length': '12' }), 12)
  assert.equal(declaredUploadSize({ [FILE_SIZE_HEADER]: '12', 'content-length': '12' }), 12)
  assert.throws(() => declaredUploadSize({}), error => {
    assert.ok(error instanceof TvkuaiError)
    assert.equal(error.code, 'missing-file-size')
    assert.equal(error.status, 411)
    return true
  })
  assert.throws(() => declaredUploadSize({ [FILE_SIZE_HEADER]: 'not-a-number' }), error => error.code === 'missing-file-size')
  assert.throws(() => declaredUploadSize({ [FILE_SIZE_HEADER]: '10', 'content-length': '11' }), error => error.code === 'size-mismatch')
  assert.throws(() => declaredUploadSize({ [FILE_SIZE_HEADER]: '0' }), error => error.code === 'missing-file-size' && error.status === 400)
})

test('upload streams exact multipart bytes and accepts receiver ok', async () => {
  const payload = randomBytes(1_500_000)
  let received = null
  let receivedHeaders = null
  const server = await listen(async (req, res) => {
    receivedHeaders = req.headers
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    received = Buffer.concat(chunks)
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('ok')
  })
  try {
    const source = Readable.from(async function* () {
      for (let offset = 0; offset < payload.length; offset += 32768) {
        yield payload.subarray(offset, offset + 32768)
      }
    }())
    const result = await uploadToProjector({
      address: '127.0.0.1',
      port: server.port,
      fileName: '测试 app.apk',
      size: payload.length,
      source,
    })
    assert.equal(result.ok, true)
    assert.equal(result.bytes, payload.length)
    assert.equal(result.response, 'ok')
    assert.equal(Number(receivedHeaders['content-length']), received.length)
    const boundary = /boundary=(.+)$/.exec(receivedHeaders['content-type'])[1]
    const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file1"; filename="测试 app.apk"\r\nContent-Type: application/vnd.android.package-archive\r\n\r\n`, 'utf8')
    assert.ok(received.subarray(0, head.length).equals(head))
    assert.ok(received.subarray(head.length, head.length + payload.length).equals(payload))
    assert.equal(received.subarray(head.length + payload.length).toString('ascii'), `\r\n--${boundary}--\r\n`)
  } finally {
    await close(server.server)
  }
})

test('a non-ok receiver response is surfaced as projector-rejected', async () => {
  const server = await listen((req, res) => {
    req.resume()
    res.writeHead(500, { 'content-type': 'text/plain' })
    res.end('disk full')
  })
  try {
    const source = Readable.from([Buffer.from('abc')])
    await assert.rejects(
      uploadToProjector({ address: '127.0.0.1', port: server.port, fileName: 'x.apk', size: 3, source }),
      error => error instanceof TvkuaiError && error.code === 'projector-rejected' && error.status === 502,
    )
  } finally {
    await close(server.server)
  }
})

test('declared size smaller than the stream is rejected before completion', async () => {
  const server = await listen((req, res) => {
    req.resume()
    res.end('ok')
  })
  try {
    const source = Readable.from([Buffer.from('too many bytes')])
    await assert.rejects(
      uploadToProjector({ address: '127.0.0.1', port: server.port, fileName: 'x.apk', size: 3, source }),
      error => error instanceof TvkuaiError && error.code === 'size-mismatch',
    )
  } finally {
    await close(server.server)
  }
})

test('host apply registers two owner-only routes as effects', () => {
  const routes = []
  const disposers = []
  const ctx = {
    webServer: { register(route) { routes.push(route); return () => {} } },
    connection: {},
    effect(effect) { const dispose = effect(); if (typeof dispose === 'function') disposers.push(dispose) },
  }
  apply(ctx)
  assert.deepEqual(routes.map(route => [route.path, route.kind, route.auth]), [
    ['/tvkuai-upload/status', 'exact', 'required'],
    ['/tvkuai-upload/upload', 'exact', 'required'],
  ])
  assert.equal(disposers.length, 2)
  assert.equal(ipv4ToInt('255.255.255.255'), 4294967295)
})

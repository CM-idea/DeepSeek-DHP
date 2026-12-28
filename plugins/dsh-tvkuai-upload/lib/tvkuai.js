/**
 * Local discovery and upload protocol for the 快传助手 projector receiver.
 *
 * The public tvkuai.com page only renders a device list. The upload form is
 * served by the projector itself on the LAN (port 1111), which modern browsers
 * may refuse to embed. Doing both steps here keeps the browser out of the
 * loop and lets us follow the projector when DHCP changes its address.
 */
import http from 'node:http'
import os from 'node:os'
import { randomBytes } from 'node:crypto'
import { promises as dns } from 'node:dns'

export const PROJECTOR_PORT = 1111
export const MAX_UPLOAD_BYTES = 6114 * 1024 * 1024
export const SCAN_CONCURRENCY = 48
export const PROBE_TIMEOUT_MS = 700
export const UPLOAD_IDLE_TIMEOUT_MS = 120_000
export const FILE_SIZE_HEADER = 'x-tvkuai-file-size'

/** Error carrying an HTTP-facing code and a readable explanation. */
export class TvkuaiError extends Error {
  constructor(code, message, status = 500, details = undefined) {
    super(message)
    this.name = 'TvkuaiError'
    this.code = code
    this.status = status
    this.details = details
  }
}

/**
 * Resolve the APK byte count from the upload request.
 *
 * Browsers normally send `content-length`, but the Desktop shell forwards
 * `dsh-app://` requests through a streaming fetch bridge. That bridge omits
 * `content-length`, so the Client also states the File's exact size in its
 * own header. Prefer that explicit value and use `content-length` as the
 * fallback for plain browser/profile launches.
 * @param headers - node:http request headers.
 * @returns The positive file byte count.
 */
export function declaredUploadSize(headers) {
  const fromHeader = headers?.[FILE_SIZE_HEADER]
  const fromLength = headers?.['content-length']
  const parse = (raw) => {
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null
    const value = Number(raw)
    return Number.isSafeInteger(value) ? value : null
  }
  const headerSize = fromHeader === undefined ? null : parse(fromHeader)
  const lengthSize = fromLength === undefined ? null : parse(fromLength)
  if (fromHeader !== undefined && headerSize === null) {
    throw new TvkuaiError('missing-file-size', 'A numeric X-TVKuai-File-Size header is required', 400)
  }
  if (headerSize === null && lengthSize === null) {
    throw new TvkuaiError('missing-file-size', 'A numeric content-length or X-TVKuai-File-Size header is required', 411)
  }
  if (headerSize !== null && lengthSize !== null && headerSize !== lengthSize) {
    throw new TvkuaiError('size-mismatch', 'The declared X-TVKuai-File-Size does not match content-length.', 400)
  }
  const size = headerSize ?? lengthSize
  if (size <= 0) {
    throw new TvkuaiError('missing-file-size', 'The file size is missing or invalid', 400)
  }
  return size
}

/** Convert a dotted IPv4 address to an unsigned 32-bit integer. */
export function ipv4ToInt(address) {
  const parts = String(address).split('.')
  if (parts.length !== 4) return null
  let result = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const value = Number(part)
    if (value < 0 || value > 255) return null
    result = result * 256 + value
  }
  return result >>> 0
}

/** Convert an unsigned 32-bit integer back to dotted IPv4. */
export function intToIpv4(value) {
  return [24, 16, 8, 0].map(shift => String((value >>> shift) & 255)).join('.')
}

/** The private IPv4 ranges a home/office projector can live on. */
export function isPrivateIPv4(address) {
  const value = ipv4ToInt(address)
  if (value === null) return false
  const first = value >>> 24
  const second = (value >>> 16) & 255
  return first === 10
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168)
}

/**
 * Return hosts worth probing on each private local IPv4 interface.
 *
 * Small subnets (/24 or narrower) are enumerated exactly. For larger subnets
 * only this host's /24 is examined, which keeps an accidental /16 interface
 * from turning one status check into a 65k-host sweep. The projector is a
 * LAN neighbor, so that is normally the same range.
 */
export function candidateAddressesFromInterfaces(interfaces = os.networkInterfaces()) {
  const targets = new Set()
  const own = new Set()
  for (const entries of Object.values(interfaces ?? {})) {
    for (const info of entries ?? []) {
      if (info === null || typeof info !== 'object') continue
      if (info.family !== 'IPv4' && info.family !== 4) continue
      const address = String(info.address ?? '')
      const ownValue = ipv4ToInt(address)
      if (ownValue === null || !isPrivateIPv4(address)) continue
      own.add(address)
      const maskValue = ipv4ToInt(info.netmask)
      let network = null
      let hostCount = null
      if (maskValue !== null) {
        network = (ownValue & maskValue) >>> 0
        hostCount = ((~maskValue) >>> 0) + 1
      }
      if (network !== null && hostCount !== null && hostCount <= 1022 && hostCount >= 4) {
        for (let offset = 1; offset < hostCount - 1; offset += 1) {
          targets.add(intToIpv4((network + offset) >>> 0))
        }
      } else {
        const base = (ownValue & 0xffffff00) >>> 0
        for (let offset = 1; offset <= 254; offset += 1) {
          targets.add(intToIpv4((base + offset) >>> 0))
        }
      }
    }
  }
  for (const address of own) targets.delete(address)
  return [...targets].sort((a, b) => (ipv4ToInt(a) ?? 0) - (ipv4ToInt(b) ?? 0))
}

/**
 * GET one candidate and confirm that it is actually a 快传助手 receiver.
 * Returns `{ address, port, url }` or null. Never throws for network failures.
 */
export function probeProjector(address, options = {}) {
  const port = options.port ?? PROJECTOR_PORT
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS
  return new Promise((resolve) => {
    let settled = false
    let request
    let timer
    const finish = (value) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(value)
      if (request !== undefined) request.destroy()
    }
    timer = setTimeout(() => finish(null), timeoutMs)
    timer.unref?.()
    try {
      request = http.get({
        host: address,
        port,
        path: '/',
        agent: false,
        headers: {
          accept: 'text/html',
          'accept-encoding': 'identity',
          'user-agent': 'DSH-TVKuai-Uploader/1.0',
        },
      }, (response) => {
        if (response.statusCode !== 200) {
          response.resume()
          finish(null)
          return
        }
        const chunks = []
        let length = 0
        response.on('data', (chunk) => {
          if (settled) return
          length += chunk.length
          if (length > 256 * 1024) {
            finish(null)
            return
          }
          chunks.push(chunk)
        })
        response.on('end', () => {
          if (settled) return
          const html = Buffer.concat(chunks).toString('utf8')
          const isReceiver = html.includes('快传助手')
            && html.includes('demo-upload')
            && /action\s*=\s*["']\/upload["']/i.test(html)
            && /type\s*=\s*["']file["']/i.test(html)
          finish(isReceiver ? { address, port, url: `http://${address}:${port}/` } : null)
        })
        response.on('error', () => finish(null))
      })
      request.on('error', () => finish(null))
    } catch {
      finish(null)
    }
  })
}

/** Give a discovered projector a friendly name when reverse DNS has one. */
export async function enrichDeviceName(device) {
  let name = null
  let hostname = null
  try {
    const reversed = await Promise.race([
      dns.reverse(device.address),
      new Promise(resolve => setTimeout(() => resolve([]), 450)),
    ])
    const reversedName = Array.isArray(reversed) ? String(reversed[0] ?? '').replace(/\.$/, '') : ''
    if (reversedName !== '') {
      hostname = reversedName
      name = reversedName.split('.')[0]
    }
  } catch {
    // Reverse DNS is optional; the IP address is enough to continue.
  }
  return { ...device, name, hostname }
}

/**
 * Resolve a remembered receiver hostname (for example DBX5S-Pro.lan) to its
 * current IPv4 address. The gateway's DNS may answer with an address on a
 * different subnet than this computer's interface; the gateway routes it.
 */
export async function resolveHostAddresses(hostname, options = {}) {
  const target = String(hostname ?? '').trim()
  if (target === '') return []
  const timeoutMs = options.timeoutMs ?? 1500
  const withTimeout = async (operation) => {
    try {
      return await Promise.race([
        operation(),
        new Promise(resolve => setTimeout(() => resolve([]), timeoutMs)),
      ])
    } catch {
      return []
    }
  }
  const [resolved, looked] = await Promise.all([
    withTimeout(() => dns.resolve4(target)),
    withTimeout(() => dns.lookup(target, { all: true, family: 4, verbatim: true }).then(rows => rows.map(row => row.address))),
  ])
  const addresses = new Set()
  for (const address of [...(resolved ?? []), ...(looked ?? [])]) {
    if (typeof address === 'string' && ipv4ToInt(address) !== null) addresses.add(address)
  }
  return [...addresses]
}

/** Probe an explicit list of addresses, bounded by a small worker pool. */
export async function scanAddresses(addresses, options = {}) {
  const queue = [...new Set(addresses)]
  const concurrency = Math.max(1, Math.min(options.concurrency ?? SCAN_CONCURRENCY, queue.length || 1))
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS
  const found = []
  let next = 0
  async function worker() {
    while (next < queue.length) {
      if (options.signal?.aborted) return
      const address = queue[next]
      next += 1
      const device = await probeProjector(address, { timeoutMs, port: options.port ?? PROJECTOR_PORT })
      if (device !== null) found.push(device)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  const unique = [...new Map(found.map(device => [device.address, device])).values()]
  return unique.sort((a, b) => (ipv4ToInt(a.address) ?? 0) - (ipv4ToInt(b.address) ?? 0))
}

/** Sweep the local private subnet(s) for running 快传助手 receivers. */
export async function scanForProjectors(options = {}) {
  const addresses = options.addresses ?? candidateAddressesFromInterfaces(options.interfaces)
  const found = await scanAddresses(addresses, options)
  return Promise.all(found.map(enrichDeviceName))
}

/** Validate and normalise the display filename supplied by the browser. */
export function normaliseApkName(input) {
  if (typeof input !== 'string') throw new TvkuaiError('missing-file-name', 'The filename is missing.', 400)
  let decoded
  try {
    decoded = decodeURIComponent(input)
  } catch {
    throw new TvkuaiError('bad-file-name', 'The filename cannot be decoded.', 400)
  }
  const name = decoded.replace(/\\/g, '/').split('/').pop()?.trim() ?? ''
  if (name === '' || name.length > 240 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new TvkuaiError('bad-file-name', 'The filename is empty, too long, or contains control characters.', 400)
  }
  if (!/\.apk$/i.test(name)) {
    throw new TvkuaiError('not-apk', 'Only .apk files can be uploaded.', 415)
  }
  return name
}

/**
 * Stream one APK to a verified projector as multipart field `file1`.
 * The source is never buffered in memory as a whole.
 */
export async function uploadToProjector({ address, fileName, size, source, port = PROJECTOR_PORT, idleTimeoutMs = UPLOAD_IDLE_TIMEOUT_MS }) {
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new TvkuaiError('missing-file-size', 'The file size is missing or invalid.', 400)
  }
  if (size > MAX_UPLOAD_BYTES) {
    throw new TvkuaiError('too-large', `The file exceeds the receiver limit of ${MAX_UPLOAD_BYTES} bytes.`, 413)
  }
  const safeName = String(fileName).replace(/[\r\n"]/g, '_')
  const boundary = `----DSHTVKuai${randomBytes(12).toString('hex')}`
  const prefix = Buffer.from(
    `--${boundary}\r\n`
    + `Content-Disposition: form-data; name="file1"; filename="${safeName}"\r\n`
    + 'Content-Type: application/vnd.android.package-archive\r\n\r\n',
    'utf8',
  )
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'ascii')
  const total = prefix.length + size + suffix.length
  const started = Date.now()
  let uploadRequest
  let received = 0

  const responsePromise = new Promise((resolve, reject) => {
    let settled = false
    const succeed = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    uploadRequest = http.request({
      host: address,
      port,
      path: '/upload',
      method: 'POST',
      agent: false,
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(total),
        'x-requested-with': 'XMLHttpRequest',
        'user-agent': 'DSH-TVKuai-Uploader/1.0',
      },
    }, (response) => {
      const chunks = []
      let length = 0
      response.on('data', (chunk) => {
        length += chunk.length
        if (length <= 8192) chunks.push(chunk)
      })
      response.on('error', (error) => fail(new TvkuaiError('upload-interrupted', error.message, 502)))
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        if (response.statusCode === 200 && /^ok$/i.test(text)) {
          succeed({
            ok: true,
            status: 200,
            response: text,
            address,
            port,
            fileName: safeName,
            bytes: size,
            durationMs: Date.now() - started,
          })
        } else {
          fail(new TvkuaiError(
            'projector-rejected',
            `The projector rejected the upload (HTTP ${String(response.statusCode ?? 0)}).`,
            502,
            { upstreamStatus: response.statusCode ?? 0, response: text.slice(0, 200) },
          ))
        }
      })
    })
    uploadRequest.on('error', (error) => {
      const code = error?.code
      if (code === 'ETIMEDOUT') {
        fail(new TvkuaiError('upload-timeout', 'The projector stopped responding while receiving the file.', 504))
      } else if (code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'ENOTFOUND') {
        fail(new TvkuaiError('projector-offline', 'The projector is no longer reachable on the local network.', 409))
      } else {
        fail(new TvkuaiError('upload-interrupted', 'The connection to the projector was interrupted.', 502))
      }
    })
    uploadRequest.setTimeout(idleTimeoutMs, () => {
      const error = new Error('Upload idle timeout')
      error.code = 'ETIMEDOUT'
      uploadRequest.destroy(error)
    })
  })
  // The write loop below may throw first; keep an early upstream rejection handled.
  responsePromise.catch(() => {})

  try {
    uploadRequest.write(prefix)
    for await (const chunk of source) {
      if (uploadRequest.destroyed) return await responsePromise
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      received += buffer.length
      if (received > size) {
        throw new TvkuaiError('size-mismatch', 'The browser sent more bytes than its declared file size.', 400)
      }
      if (!uploadRequest.write(buffer)) {
        await Promise.race([
          new Promise(resolve => uploadRequest.once('drain', resolve)),
          responsePromise,
        ])
        if (uploadRequest.destroyed) return await responsePromise
      }
    }
    if (received !== size) {
      if (uploadRequest.destroyed) return await responsePromise
      throw new TvkuaiError('size-mismatch', `The upload was incomplete: expected ${String(size)} bytes, received ${String(received)}.`, 400)
    }
    uploadRequest.end(suffix)
  } catch (error) {
    uploadRequest.destroy()
    if (error instanceof TvkuaiError) throw error
    throw new TvkuaiError('upload-interrupted', 'The upload was interrupted before all bytes were received.', 400)
  }
  return responsePromise
}

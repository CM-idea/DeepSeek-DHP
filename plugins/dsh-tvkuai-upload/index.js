/**
 * Host half of DSH TVKuai Upload.
 *
 * Two owner-only routes back the Client panel:
 *   GET  /tvkuai-upload/status
 *     Sweep the local private subnet(s) for a running 快传助手 receiver.
 *   POST /tvkuai-upload/upload?address=10.0.0.232
 *     Stream one raw APK body to that receiver as multipart field `file1`.
 *
 * Detection and transfer happen in this process, so the browser never needs
 * permission to contact a private IP from the public tvkuai page.
 */
import {
  declaredUploadSize,
  MAX_UPLOAD_BYTES,
  TvkuaiError,
  candidateAddressesFromInterfaces,
  enrichDeviceName,
  isPrivateIPv4,
  normaliseApkName,
  probeProjector,
  resolveHostAddresses,
  scanAddresses,
  scanForProjectors,
  uploadToProjector,
} from './lib/tvkuai.js'
import {
  knownReceiversFile,
  loadKnownReceivers,
  mergeKnownReceivers,
  saveKnownReceivers,
} from './lib/known-receivers.js'

export const name = 'tvkuai-upload'
export const inject = ['webServer', 'connection']

const STATUS_PATH = '/tvkuai-upload/status'
const UPLOAD_PATH = '/tvkuai-upload/upload'

/** Last set of receivers seen by the Host; also avoids a subnet sweep while online. */
let lastDevices = []
let currentDiscovery = null
const KNOWN_RECEIVERS_FILE = knownReceiversFile()

/** Send JSON and never allow intermediary caches to keep device state. */
function sendJson(res, status, payload) {
  if (res.destroyed || res.writableEnded) return
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(JSON.stringify(payload))
}

/** Refuse a request that is not from the local DSH owner. */
function refused(ctx, req, res, peer) {
  if (peer !== undefined && peer !== null) {
    if (peer.principal === undefined || peer.principal.kind !== 'owner') {
      res.statusCode = 403
      res.end()
      return true
    }
    return false
  }
  const connection = ctx.connection
  if (connection !== undefined && connection !== null) {
    if (typeof connection.requestRejection === 'function') {
      const rejection = connection.requestRejection({ headers: req.headers })
      if (rejection !== undefined) {
        res.statusCode = rejection
        res.end()
        return true
      }
      return false
    }
    if (typeof connection.admit === 'function') {
      let admission
      try {
        admission = connection.admit({ headers: req.headers })
      } catch (error) {
        console.error('[tvkuai-upload] connection admission failed', error)
        res.statusCode = 503
        res.end()
        return true
      }
      const rejection = admission === undefined || admission === null ? undefined : admission.rejection
      if (rejection !== undefined) {
        res.statusCode = rejection
        res.end()
        return true
      }
      return false
    }
  }
  res.statusCode = 403
  res.end()
  return true
}

/**
 * Return online receivers. Re-check this process's last receivers first, then
 * resolve remembered receiver hostnames (their DHCP lease may have moved to a
 * different subnet routed by the gateway), and only then sweep the local
 * private interfaces.
 */
export async function discoverProjectors() {
  if (currentDiscovery !== null) return currentDiscovery
  currentDiscovery = (async () => {
    const started = Date.now()
    let devices = []
    const localCandidates = candidateAddressesFromInterfaces()
    const noPrivateLan = localCandidates.length === 0
    let known = []
    try {
      known = await loadKnownReceivers(KNOWN_RECEIVERS_FILE)
    } catch {
      known = []
    }

    // Fast path: the receivers this Host process already knows and can still reach.
    if (lastDevices.length > 0) {
      const verified = await Promise.all(lastDevices.map(async (previous) => {
        const online = await probeProjector(previous.address, { timeoutMs: 1400 })
        return online === null ? null : { ...online, name: previous.name ?? null, hostname: previous.hostname ?? null }
      }))
      devices = verified.filter(Boolean)
    }

    // A projector may be moved by DHCP to another subnet reachable through the
    // gateway (the previous address is then unreachable from the local /24).
    // Resolve the DNS names remembered from earlier discoveries to find it.
    if (devices.length === 0) {
      const hints = [...lastDevices, ...known]
      const addressToHint = new Map()
      const targets = []
      for (const hint of hints) {
        if (typeof hint.address === 'string' && isPrivateIPv4(hint.address)) {
          targets.push(hint.address)
          if (!addressToHint.has(hint.address)) addressToHint.set(hint.address, hint)
        }
      }
      const hostnames = [...new Set(hints.flatMap(hint => [hint.hostname, hint.name])
        .filter(value => typeof value === 'string' && value.trim() !== ''))]
      if (hostnames.length > 0) {
        const resolved = await Promise.all(hostnames.map(async hostname => ({
          hostname,
          addresses: await resolveHostAddresses(hostname),
        })))
        for (const item of resolved) {
          const hint = hints.find(candidate => [candidate.hostname, candidate.name]
            .some(value => typeof value === 'string' && value.toLowerCase() === item.hostname.toLowerCase()))
          for (const address of item.addresses) {
            if (!isPrivateIPv4(address)) continue
            targets.push(address)
            if (hint && !addressToHint.has(address)) addressToHint.set(address, hint)
          }
        }
      }
      const uniqueTargets = [...new Set(targets)]
      if (uniqueTargets.length > 0) {
        const found = await scanAddresses(uniqueTargets, { timeoutMs: 1600 })
        devices = await Promise.all(found.map(async (online) => {
          const enriched = await enrichDeviceName(online)
          const hint = addressToHint.get(online.address) ?? null
          return {
            ...enriched,
            name: enriched.name ?? hint?.name ?? null,
            hostname: enriched.hostname ?? hint?.hostname ?? null,
          }
        }))
      }
    }

    // Last resort: sweep this computer's own private subnet(s).
    if (devices.length === 0 && !noPrivateLan) {
      const found = await scanForProjectors({ addresses: localCandidates })
      const knownByAddress = new Map(known.filter(item => typeof item.address === 'string').map(item => [item.address, item]))
      devices = found.map((device) => {
        const hint = knownByAddress.get(device.address) ?? null
        return { ...device, name: device.name ?? hint?.name ?? null, hostname: device.hostname ?? hint?.hostname ?? null }
      })
    }

    lastDevices = devices
    if (devices.length > 0) {
      try {
        const merged = mergeKnownReceivers(known, devices)
        if (JSON.stringify(merged) !== JSON.stringify(known)) await saveKnownReceivers(KNOWN_RECEIVERS_FILE, merged)
      } catch (error) {
        console.warn('[tvkuai-upload] could not remember receiver names', error)
      }
    }
    return {
      devices,
      checkedAt: new Date(started).toISOString(),
      durationMs: Date.now() - started,
      noPrivateLan,
    }
  })()
  try {
    return await currentDiscovery
  } finally {
    currentDiscovery = null
  }
}

/** GET receiver state for the Client panel. */
async function handleStatus(ctx, req, res, peer) {
  if (refused(ctx, req, res, peer)) return
  if (req.method !== 'GET') {
    res.statusCode = 405
    res.setHeader('allow', 'GET')
    res.end()
    return
  }
  const result = await discoverProjectors()
  sendJson(res, 200, { ok: true, ...result })
}

/** POST raw APK bytes and proxy them to the projector's own /upload receiver. */
async function handleUpload(ctx, req, res, peer) {
  if (refused(ctx, req, res, peer)) return
  if (req.method !== 'POST') {
    res.statusCode = 405
    res.setHeader('allow', 'POST')
    res.end()
    return
  }
  const media = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (media !== 'application/octet-stream') {
    throw new TvkuaiError('unsupported-media-type', 'content-type must be application/octet-stream', 415)
  }
  const url = new URL(req.url ?? UPLOAD_PATH, 'http://dsh.local')
  const address = url.searchParams.get('address') ?? ''
  if (!isPrivateIPv4(address)) {
    throw new TvkuaiError('bad-target', 'address must be a private IPv4 address on the local network', 400)
  }
  const fileName = normaliseApkName(req.headers['x-tvkuai-file-name'])
  // The Desktop shell bridges dsh-app:// requests through fetch with a
  // streaming body, which drops content-length. The Client states the File's
  // size explicitly; fall back to content-length for direct browser launches.
  const size = declaredUploadSize(req.headers)
  if (size > MAX_UPLOAD_BYTES) {
    throw new TvkuaiError('too-large', `The file exceeds the receiver limit of ${String(MAX_UPLOAD_BYTES)} bytes`, 413)
  }

  // Confirm the target still speaks the receiver's protocol; never post a file
  // to an address that merely happens to have port 1111 open.
  const online = await probeProjector(address, { timeoutMs: 1600 })
  if (online === null) {
    lastDevices = lastDevices.filter(device => device.address !== address)
    throw new TvkuaiError('projector-offline', 'The projector is no longer reachable on the local network.', 409)
  }
  const previous = lastDevices.find(device => device.address === address)
  const result = await uploadToProjector({ address, fileName, size, source: req })
  const known = previous ?? online
  lastDevices = [
    ...lastDevices.filter(device => device.address !== address),
    { ...known, address, name: known.name ?? null },
  ]
  sendJson(res, 200, result)
}

/** Wrap a route so one failure cannot take down the web server. */
function safeHandler(ctx, operation) {
  return async (req, res, peer) => {
    try {
      if (operation === 'status') await handleStatus(ctx, req, res, peer)
      else await handleUpload(ctx, req, res, peer)
    } catch (error) {
      // Discard unread upload bytes so the browser gets the error rather than a reset.
      if (!req.readableEnded) req.resume()
      if (res.destroyed || res.writableEnded) return
      if (res.headersSent) {
        res.end()
        return
      }
      if (error instanceof TvkuaiError) {
        sendJson(res, error.status, {
          ok: false,
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        })
      } else {
        console.error('[tvkuai-upload] unexpected route failure', error)
        sendJson(res, 500, {
          ok: false,
          code: 'internal-error',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }
}

/** Register both authenticated routes as effects owned by this plugin. */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: STATUS_PATH,
    auth: 'required',
    handler: safeHandler(ctx, 'status'),
  }), `tvkuai-upload: GET ${STATUS_PATH}`)
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: UPLOAD_PATH,
    auth: 'required',
    handler: safeHandler(ctx, 'upload'),
  }), `tvkuai-upload: POST ${UPLOAD_PATH}`)
}

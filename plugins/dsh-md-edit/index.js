/**
 * Host half of the Markdown preview editor.
 *
 * The workspace-files Remote is read-only, so the browser half needs a write
 * channel. This plugin registers two authenticated routes:
 *
 *   POST /md-edit/open  { path }                          -> { text, mtimeMs, absolutePath }
 *   POST /md-edit/save  { path, text, ifMtimeMs, force }  -> { ok, mtimeMs, bytes } | 409 changed-on-disk
 *
 * Security in one place:
 * - every request passes the Host/Origin + browser-session fence (`connection`);
 * - the target must be an absolute path to an existing regular Markdown file
 *   that is not a symlink — nothing is ever created;
 * - bodies are bounded JSON, text is bounded and must be valid UTF-8;
 * - a save refuses to overwrite a file whose mtime moved since the editor read
 *   it, unless the user explicitly asks to overwrite.
 *
 * Deliberately not fenced to the session workspace: DSH itself previews files
 * outside it, and this editor must be able to save the same file it displays.
 */
import { extname, isAbsolute, resolve } from 'node:path'
import { lstat, readFile, realpath, stat, writeFile } from 'node:fs/promises'

/** Cordis function-plugin name. */
export const name = 'md-edit'

/** Route carrier and browser trust fence. */
export const inject = ['webServer', 'connection']

const OPEN_PATH = '/md-edit/open'
const SAVE_PATH = '/md-edit/save'
/** One route body: JSON with escaped text, so allow twice the text ceiling. */
const BODY_LIMIT_BYTES = 8 * 1024 * 1024
/** One Markdown file this editor may open or store. */
const TEXT_LIMIT_BYTES = 2 * 1024 * 1024
const MARKDOWN_SUFFIXES = new Set(['.md', '.markdown', '.mdown', '.mkd'])

/** Strict UTF-8: a binary file is refused instead of being saved back mangled. */
const utf8 = new TextDecoder('utf-8', { fatal: true })

/** Message text for logs and route failures. */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/** JSON response: live editor facts, never cached. */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** Refusal with a stable machine code and a readable message. */
function fail(res, status, code, message) {
  sendJson(res, status, { code, message })
}

/** Collect a bounded UTF-8 JSON body; null once the ceiling is passed. */
async function readBoundedBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > BODY_LIMIT_BYTES) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size).toString('utf8')
}

/** Parse a JSON object body; null for anything else. */
function jsonObject(text) {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null
}

/**
 * Validate one requested file: absolute, Markdown, existing, regular, not a link.
 * @returns `{ target, facts }` or `{ error: { status, code, message } }`.
 */
async function resolveTarget(requested) {
  if (typeof requested !== 'string' || requested === '' || !isAbsolute(requested)) {
    return { error: { status: 400, code: 'bad-request', message: 'path must be an absolute file path' } }
  }
  if (!MARKDOWN_SUFFIXES.has(extname(requested).toLowerCase())) {
    return { error: { status: 400, code: 'not-markdown', message: 'only Markdown files can be edited' } }
  }
  const target = resolve(requested)
  let facts
  try {
    facts = await lstat(target)
  } catch {
    return { error: { status: 404, code: 'not-found', message: 'the file does not exist' } }
  }
  if (facts.isSymbolicLink()) {
    return { error: { status: 400, code: 'symlink', message: 'symbolic links are not editable' } }
  }
  if (!facts.isFile()) {
    return { error: { status: 400, code: 'not-regular-file', message: 'the path is not a regular file' } }
  }
  try {
    const real = await realpath(target)
    return { target: real, facts: await stat(real) }
  } catch {
    return { error: { status: 404, code: 'not-found', message: 'the file does not exist' } }
  }
}

/** Read one Markdown file for the editor. */
async function openRoute(res, target) {
  let bytes
  try {
    bytes = await readFile(target)
  } catch (error) {
    fail(res, 500, 'read-failed', messageOf(error))
    return
  }
  if (bytes.byteLength > TEXT_LIMIT_BYTES) {
    fail(res, 413, 'too-large', `the file is larger than ${String(TEXT_LIMIT_BYTES)} bytes`)
    return
  }
  let text
  try {
    text = utf8.decode(bytes)
  } catch {
    fail(res, 415, 'not-text', 'the file is not valid UTF-8 text')
    return
  }
  const info = await stat(target).catch(() => undefined)
  sendJson(res, 200, { text, mtimeMs: info === undefined ? 0 : info.mtimeMs, absolutePath: target })
}

/** Store one Markdown file, refusing to overwrite an unseen newer version. */
async function saveRoute(res, target, facts, body) {
  if (typeof body.text !== 'string') {
    fail(res, 400, 'bad-request', 'text must be a string')
    return
  }
  const bytes = Buffer.byteLength(body.text, 'utf8')
  if (bytes > TEXT_LIMIT_BYTES) {
    fail(res, 413, 'too-large', `the text is larger than ${String(TEXT_LIMIT_BYTES)} bytes`)
    return
  }
  if (body.force !== true && typeof body.ifMtimeMs === 'number' && Math.abs(facts.mtimeMs - body.ifMtimeMs) > 0.5) {
    fail(res, 409, 'changed-on-disk', 'the file changed on disk since it was opened')
    return
  }
  try {
    await writeFile(target, body.text, 'utf8')
  } catch (error) {
    fail(res, 500, 'write-failed', messageOf(error))
    return
  }
  const info = await stat(target).catch(() => undefined)
  sendJson(res, 200, { ok: true, bytes: info === undefined ? bytes : info.size, mtimeMs: info === undefined ? 0 : info.mtimeMs, absolutePath: target })
}

/**
 * Apply the browser trust fence to one route.
 *
 * DSH 0.2.3+ admits the request in `webServer` and passes its Peer; older
 * builds hand the handler no Peer, so the route asks `connection`. Anything
 * that cannot be verified is refused.
 * @returns true when the request was refused and its response ended.
 */
function refuseRequest(ctx, req, res, peer) {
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
        console.error('[md-edit] connection admission failed', error)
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

/** One dispatch: trust fence, method, media type, bounded body, target, operation. */
async function dispatch(ctx, req, res, operation, peer) {
  if (refuseRequest(ctx, req, res, peer)) return
  if (req.method !== 'POST') {
    res.statusCode = 405
    res.setHeader('allow', 'POST')
    res.end()
    return
  }
  const essence = String(req.headers['content-type']).split(';', 1)[0].trim().toLowerCase()
  if (essence !== 'application/json') {
    fail(res, 415, 'unsupported-media-type', 'content-type must be application/json')
    return
  }
  let raw
  try {
    raw = await readBoundedBody(req)
  } catch {
    fail(res, 400, 'bad-request', 'request body unreadable')
    return
  }
  if (raw === null) {
    fail(res, 413, 'payload-too-large', 'request body is too large')
    return
  }
  const body = jsonObject(raw)
  if (body === null) {
    fail(res, 400, 'bad-request', 'request body must be a JSON object')
    return
  }
  const resolved = await resolveTarget(body.path)
  if (resolved.error !== undefined) {
    const error = resolved.error
    fail(res, error.status, error.code, error.message)
    return
  }
  if (operation === 'open') {
    await openRoute(res, resolved.target)
    return
  }
  await saveRoute(res, resolved.target, resolved.facts, body)
}

/** Route handler wrapper: one failure cannot take the web server down. */
function safeHandler(ctx, operation) {
  return async (req, res, peer) => {
    try {
      await dispatch(ctx, req, res, operation, peer)
    } catch (error) {
      if (res.headersSent) {
        res.end()
        return
      }
      fail(res, 500, 'route-failed', messageOf(error))
    }
  }
}

/**
 * Register the open and save routes behind the connection trust fence.
 * @param ctx - host context carrying the web server and the connection fence.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: OPEN_PATH,
    handler: safeHandler(ctx, 'open'),
  }), `md-edit: POST ${OPEN_PATH}`)
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: SAVE_PATH,
    handler: safeHandler(ctx, 'save'),
  }), `md-edit: POST ${SAVE_PATH}`)
}

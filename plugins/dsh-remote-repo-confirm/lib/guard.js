/**
 * Static detection for tool calls that may write to a remote Git repository.
 *
 * This is deliberately conservative: a false positive only asks the human for
 * confirmation, while missing an operation would let it run unconfirmed.
 * The guard never decides that an answer is approved; index.js asks the
 * composed userQuestions answerer and accepts only an exact one-shot click.
 */
import fs from 'node:fs'
import path from 'node:path'

export const APPROVE_LABEL = '确认并允许本会话'
export const REJECT_LABEL = '取消'
export const QUESTION_ID = 'remote-repo-confirm'
export const QUESTION_HEADER = '远程仓库操作确认'

export const CATEGORY_LABELS = {
  push: '上传代码（git push）',
  merge: '合并 Pull Request / MR',
  reply: '回复、评论或审核',
  release: '上传或修改发行版',
  api: '通过 GitHub/GitLab API 写入',
  remoteWrite: '修改远程仓库',
  remoteConfig: '修改远程仓库地址配置',
  httpWrite: '通过 HTTP 写入代码托管仓库',
  browserUi: '在浏览器中操作代码托管仓库页面',
  guardOff: '停用或移除本确认守卫',
}

/**
 * Plain-language account of every kind of operation the guard can flag.
 * The confirmation card shows this instead of only raw commands, so a human
 * who does not read shell syntax can still understand what will happen.
 */
export const PLAIN_ACTIONS = {
  push: {
    what: '把本地已经提交的代码上传到远程仓库（也就是 git push）',
    why: '为了让远端分支也包含这些新提交，其他人或自动构建才能拿到并使用它们。',
    impact: '远端分支会被更新或新增；如果推送的是共享分支，别人可能马上拉到这些改动。',
  },
  merge: {
    what: '在远程仓库里合并 Pull Request / MR',
    why: '为了把已经完成的改动合入目标分支，让这些改动正式进入远端主线。',
    impact: '目标分支会多出合并后的内容，对应的 Pull Request / MR 会被标记为已合并。',
  },
  reply: {
    what: '在远程仓库的 Issue / PR 里发表评论、回复或审核意见',
    why: '为了把修改说明、审查意见或处理结果留给对方看，并留下公开记录。',
    impact: '评论、回复或审核意见会公开发布在仓库里。',
  },
  release: {
    what: '创建、修改或在远程仓库上传 Release / 发行版及其附件',
    why: '为了把新版本或安装包发布给使用者下载、安装或自动更新。',
    impact: '新的发行版或附件会出现在仓库的 Release 页面，可能立刻被用户或自动更新流程拿到。',
  },
  api: {
    what: '调用代码托管平台的 API 修改远程仓库里的数据',
    why: '可能是要更新评论、标签、合并状态或其他仓库数据，让远端记录和这次操作保持一致。',
    impact: '远程仓库里的数据会改变，具体变化取决于这次 API 请求的内容。',
  },
  remoteWrite: {
    what: '修改远程仓库里的内容或设置',
    why: '为了更新远端仓库的状态或内容。',
    impact: '远程仓库的数据或设置会发生改变。',
  },
  remoteConfig: {
    what: '修改本地 Git 仓库保存的远端地址配置',
    why: '为了把之后推送和拉取的目标换成新的远程地址。',
    impact: '本地仓库的远端（remote）配置会被修改，之后推送或拉取会发往新的地址。',
  },
  httpWrite: {
    what: '通过 HTTP 请求写入远程代码托管仓库（如 GitHub、GitLab 等）',
    why: '为了把评论、标签、发行版或文件数据写进这个远程代码仓库。',
    impact: '对应的远程代码仓库内容会被修改。',
  },
  browserUi: {
    what: '在浏览器里点击、填写或提交代码托管仓库（如 GitHub）页面上的内容',
    why: '为了通过网页完成合并、评论、上传等远程代码仓库操作。',
    impact: '网页上的操作会被真实提交，可能修改这个远程代码仓库。',
  },
  guardOff: {
    what: '关闭或移除这个远程仓库确认守卫',
    why: '助手想停用这道确认保护；关闭后，这类远程写操作就不会再被拦截。',
    impact: '针对远程仓库写操作的拦截和会话内放行记忆会停止生效，之后的远程写操作可以直接执行。',
  },
}

const SCRIPT_EXT = /\.(?:ps1|psm1|bat|cmd|sh|bash|zsh|js|mjs|cjs|py|rb|pl)$/i
const SCRIPT_LIST = '(?:ps1|psm1|bat|cmd|sh|bash|zsh|js|mjs|cjs|py|rb|pl)'

/** Read one shell-like command's tokens from just after its executable name. */
function readTokens(source, start) {
  const tokens = []
  let token = ''
  let quote = ''
  let i = start
  const push = () => {
    if (token !== '') tokens.push(token)
    token = ''
  }
  while (i < source.length) {
    const ch = source[i]
    if (quote !== '') {
      if (ch === quote) {
        quote = ''
        i++
        continue
      }
      if (ch === '\\' && quote === '"' && i + 1 < source.length) {
        token += source[i + 1]
        i += 2
        continue
      }
      token += ch
      i++
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch
      i++
      continue
    }
    if (ch === '\r') {
      i++
      continue
    }
    if (ch === '\n' || ch === ';' || ch === '|' || ch === '&' || ch === ')' || ch === '}') break
    if (ch === '>' || ch === '<') break
    if (/\s/.test(ch)) {
      push()
      i++
      continue
    }
    token += ch
    i++
  }
  push()
  return tokens
}

function startAfterName(source, match) {
  let i = (match.index ?? 0) + match[0].length
  while (source[i] === '"' || source[i] === "'") i++
  return i
}

function addFinding(findings, category, snippet, via) {
  const clean = String(snippet ?? '').replace(/\s+/g, ' ').trim()
  const item = {
    category,
    label: CATEGORY_LABELS[category] ?? CATEGORY_LABELS.remoteWrite,
    snippet: clean.length > 360 ? `${clean.slice(0, 357)}…` : clean,
  }
  if (via) item.via = via
  findings.push(item)
}

function firstPositional(tokens, from) {
  let i = from
  while (i < tokens.length) {
    const t = tokens[i]
    if (!t.startsWith('-')) return i
    if (t === '-R' || t === '--repo' || t === '--hostname') i += 2
    else i++
  }
  return -1
}

function classifyGhApi(tokens, from) {
  let method = ''
  let impliedBody = false
  for (let i = from; i < tokens.length; i++) {
    const t = tokens[i]
    const lower = t.toLowerCase()
    if (lower === '-x' || lower === '--method') {
      method = (tokens[i + 1] ?? '').toUpperCase()
      i++
    } else if (lower.startsWith('--method=')) {
      method = lower.slice('--method='.length).toUpperCase()
    } else if (lower.startsWith('-x') && lower.length > 2) {
      method = lower.slice(2).toUpperCase()
    } else if (['-f', '--raw-field', '-F', '--field', '--input'].includes(t)) {
      impliedBody = true
      i++
    } else if (lower.startsWith('--field=') || lower.startsWith('--raw-field=') || lower.startsWith('--input=')) {
      impliedBody = true
    }
  }
  const effective = method || (impliedBody ? 'POST' : 'GET')
  return effective === 'GET' || effective === 'HEAD' ? null : { method: effective }
}

function classifyGh(group, action, tokens, actionIndex) {
  if (group === 'api') {
    const api = classifyGhApi(tokens, actionIndex)
    return api ? ['api', `gh api ${api.method} ${tokens.slice(1).join(' ')}`] : null
  }
  if (!action) return null
  const a = action.toLowerCase()
  if (group === 'pr') {
    if (a === 'merge') return ['merge', `gh pr ${a}`]
    if (a === 'comment' || a === 'review') return ['reply', `gh pr ${a}`]
    if (['view', 'list', 'status', 'diff', 'checks', 'checkout'].includes(a)) return null
    return ['remoteWrite', `gh pr ${a}`]
  }
  if (group === 'issue') {
    if (a === 'comment') return ['reply', `gh issue ${a}`]
    if (['view', 'list', 'status', 'search'].includes(a)) return null
    return ['remoteWrite', `gh issue ${a}`]
  }
  if (group === 'release') {
    if (['view', 'list', 'download', 'verify'].includes(a)) return null
    return ['release', `gh release ${a}`]
  }
  if (group === 'repo') {
    if (['view', 'list', 'clone', 'set-default'].includes(a)) return null
    return ['remoteWrite', `gh repo ${a}`]
  }
  const readonly = {
    secret: ['list'],
    variable: ['list', 'get'],
    label: ['list'],
    workflow: ['list', 'view'],
    run: ['view', 'list', 'watch', 'status', 'download'],
    project: ['view', 'list', 'item-list', 'field-list'],
    ruleset: ['view', 'list', 'check'],
    cache: ['list'],
    gist: ['view', 'list', 'clone'],
  }
  if (Object.hasOwn(readonly, group)) {
    if (readonly[group].includes(a)) return null
    return ['remoteWrite', `gh ${group} ${a}`]
  }
  return null
}

function classifyGlab(group, action) {
  if (!action) return null
  const a = action.toLowerCase()
  if (group === 'mr') {
    if (a === 'merge') return ['merge', `glab mr ${a}`]
    if (a === 'note' || a === 'comment') return ['reply', `glab mr ${a}`]
    if (['view', 'list', 'diff', 'checks', 'checkout'].includes(a)) return null
    return ['remoteWrite', `glab mr ${a}`]
  }
  if (group === 'issue') {
    if (a === 'note' || a === 'comment') return ['reply', `glab issue ${a}`]
    if (['view', 'list'].includes(a)) return null
    return ['remoteWrite', `glab issue ${a}`]
  }
  if (group === 'release') {
    if (['view', 'list', 'download'].includes(a)) return null
    return ['release', `glab release ${a}`]
  }
  if (group === 'repo') {
    if (['view', 'list', 'clone'].includes(a)) return null
    return ['remoteWrite', `glab repo ${a}`]
  }
  return null
}

function classifyGitSub(tokens, actionIndex) {
  let i = actionIndex
  let aliasPush = false
  while (i < tokens.length && tokens[i].startsWith('-')) {
    const t = tokens[i].toLowerCase()
    if (t === '-c' && tokens[i + 1] && /^alias\.[^=]+=(?:!?git\s+)?(?:push|send-pack)$/i.test(tokens[i + 1])) {
      aliasPush = true
    }
    if (['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--exec-path', '--config-env'].includes(t)) {
      i += 2
      continue
    }
    i++
  }
  let sub = tokens[i]?.toLowerCase()
  if (aliasPush) sub = 'push'
  if (!sub) return null
  if (sub === 'push' || sub === 'send-pack') return ['push', `git ${tokens.slice(i).join(' ')}`]
  if (sub === 'remote') {
    const act = tokens[i + 1]?.toLowerCase()
    if (['add', 'remove', 'rm', 'rename', 'set-url', 'set-branches'].includes(act))
      return ['remoteConfig', `git remote ${act}`]
  }
  return null
}

function classifyShellCommands(text) {
  const findings = []
  for (const m of text.matchAll(/(?<![A-Za-z0-9_.-])(?:git|git\.exe)(?=["']?\s)/gi)) {
    const tokens = readTokens(text, startAfterName(text, m))
    if (!tokens.length) continue
    const hit = classifyGitSub(tokens, 0)
    if (hit) addFinding(findings, hit[0], hit[1])
  }
  for (const m of text.matchAll(/(?<![A-Za-z0-9_.-])(?:gh|gh\.exe)(?=["']?\s)/gi)) {
    const tokens = readTokens(text, startAfterName(text, m))
    if (!tokens.length) continue
    const groupIdx = firstPositional(tokens, 0)
    if (groupIdx < 0) continue
    const group = tokens[groupIdx].toLowerCase()
    if (group === 'api') {
      const api = classifyGhApi(tokens, groupIdx + 1)
      if (api) addFinding(findings, 'api', `gh api ${api.method} ${tokens.slice(groupIdx + 1).join(' ')}`)
      continue
    }
    const actionIdx = firstPositional(tokens, groupIdx + 1)
    const action = actionIdx < 0 ? '' : tokens[actionIdx]
    const hit = classifyGh(group, action, tokens, actionIdx)
    if (hit) addFinding(findings, hit[0], hit[1])
  }
  for (const m of text.matchAll(/(?<![A-Za-z0-9_.-])(?:glab|glab\.exe)(?=["']?\s)/gi)) {
    const tokens = readTokens(text, startAfterName(text, m))
    const groupIdx = firstPositional(tokens, 0)
    if (groupIdx < 0) continue
    if (tokens[groupIdx].toLowerCase() === 'api') {
      const tail = tokens.slice(groupIdx + 1)
      const joined = tail.join(' ')
      const method = joined.match(/(?:^|\s)(?:-X|--method)\s+([A-Za-z]+)/i)?.[1]?.toUpperCase()
      const hasBody = tail.some(t => /^-f$|^--field$|^--raw-field$|^-F$|^--input$/i.test(t))
      const effective = method || (hasBody ? 'POST' : 'GET')
      if (!['GET', 'HEAD'].includes(effective)) addFinding(findings, 'api', `glab api ${effective} ${joined}`)
      continue
    }
    const actionIdx = firstPositional(tokens, groupIdx + 1)
    const action = actionIdx < 0 ? '' : tokens[actionIdx]
    const hit = classifyGlab(tokens[groupIdx].toLowerCase(), action)
    if (hit) addFinding(findings, hit[0], hit[1])
  }
  return findings
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

// Only code-hosting targets count as a "remote repository" here. A generic
// HTTP write (a LAN projector, an IoT API, a webhook, a file-sharing site,
// etc.) is outside this guard's scope.
const CODE_REPO_HOST_SUFFIXES = [
  'github.com',
  'githubusercontent.com',
  'gitlab.com',
  'gitee.com',
  'bitbucket.org',
  'bitbucket.io',
  'codeberg.org',
  'gitea.com',
  'gogs.io',
  'sourceforge.net',
  'sr.ht',
  'dev.azure.com',
  'visualstudio.com',
]
const CODE_REPO_HOST_LABEL = /(?:^|\.)(?:git|github|gitlab|gitee|gitea|bitbucket|codeberg|gogs|sourceforge)(?:\.|$)/i

/** Whether a hostname belongs to a code-hosting service, including self-hosted Git instances. */
export function isCodeRepoHostname(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!host) return false
  if (CODE_REPO_HOST_SUFFIXES.some(suffix => host === suffix || host.endsWith('.' + suffix))) return true
  return CODE_REPO_HOST_LABEL.test(host)
}

/** Read a hostname from a URL token; accepts scheme-less "host/path" tokens too. */
function hostnameFromUrlValue(value) {
  const raw = String(value ?? '').trim().replace(/^['"`]|['"`]$/g, '')
  if (!raw) return null
  const candidates = [raw]
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i.test(raw)) {
    candidates.push('https://' + raw)
  }
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate)
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.hostname.toLowerCase()
    } catch {
      // Not a URL; a command token such as a flag or a relative file path.
    }
  }
  return null
}

function httpHostsInText(text) {
  const hosts = []
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s'"`<>]+/gi)) {
    const host = hostnameFromUrlValue(match[0].replace(/[),.;]+$/, ''))
    if (host) hosts.push(host)
  }
  return hosts
}

function textTargetsCodeRepo(text) {
  if (httpHostsInText(text).some(isCodeRepoHostname)) return true
  // Code-usage comments and string fragments often name a host without a
  // scheme ("// github.com merge", "api.github.com"). Match bare hostnames
  // too, still requiring a real code-hosting suffix/label.
  for (const match of text.matchAll(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi)) {
    if (isCodeRepoHostname(match[0])) return true
  }
  return false
}

function commandTargetsCodeRepo(tokens, text) {
  let sawHttpUrl = false
  for (const token of tokens) {
    const host = hostnameFromUrlValue(token)
    if (host === null) continue
    sawHttpUrl = true
    if (isCodeRepoHostname(host)) return true
  }
  // A URL held in a PowerShell variable is visible in the enclosing text but
  // not in this command's tokens; use that context only when the command
  // itself names no URL (so an unrelated non-repo URL never falls through).
  return !sawHttpUrl && textTargetsCodeRepo(text)
}

function classifyHttpWrites(text) {
  const findings = []
  const commandRe = /(?<![A-Za-z0-9_.-])(curl(?:\.exe)?|wget(?:\.exe)?|Invoke-RestMethod|Invoke-WebRequest|irm|iwr|Start-BitsTransfer)(?=\s)/gi
  for (const m of text.matchAll(commandRe)) {
    const cmd = m[1].toLowerCase()
    const tokens = readTokens(text, startAfterName(text, m))
    const targetsCodeRepo = commandTargetsCodeRepo(tokens, text)
    if (cmd.startsWith('curl')) {
      let method = ''
      let body = false
      let upload = false
      let forceGet = false
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i]
        const lower = t.toLowerCase()
        if (lower === '-x' || lower === '--request') method = (tokens[i + 1] ?? '').toUpperCase()
        else if (lower.startsWith('--request=')) method = lower.slice('--request='.length).toUpperCase()
        else if (lower.startsWith('-x') && lower.length > 2) method = lower.slice(2).toUpperCase()
        else if (['-d', '--data', '--data-ascii', '--data-binary', '--data-raw', '--data-urlencode', '--json'].includes(lower)) body = true
        else if (['-f', '--form', '--form-string'].includes(lower)) body = true
        else if (['-t', '--upload-file'].includes(lower)) upload = true
        else if (['-g', '--get'].includes(lower)) forceGet = true
      }
      if (targetsCodeRepo && ((method && !['GET', 'HEAD'].includes(method)) || upload || (body && !forceGet)))
        addFinding(findings, 'httpWrite', `curl ${method || (upload ? 'UPLOAD' : 'POST')} ${tokens.slice(0, 12).join(' ')}`)
    } else if (cmd.startsWith('wget')) {
      const joined = tokens.join(' ').toLowerCase()
      if (targetsCodeRepo && /(?:--method\s+|--post-data|--post-file|--body-data|--body-file)/.test(joined))
        addFinding(findings, 'httpWrite', `wget ${tokens.slice(0, 12).join(' ')}`)
    } else if (cmd.startsWith('start-bitstransfer')) {
      if (targetsCodeRepo && tokens.some(t => /^-transfertype$/i.test(t) || /^-transfertype=upload$/i.test(t)) && tokens.join(' ').toLowerCase().includes('upload'))
        addFinding(findings, 'httpWrite', `Start-BitsTransfer ${tokens.slice(0, 12).join(' ')}`)
    } else {
      const joined = tokens.join(' ')
      const method = joined.match(/(?:^|\s)-(?:me(?:thod)?)\s+["']?([A-Za-z]+)/i)?.[1]?.toUpperCase()
      const hasBody = tokens.some(t => /^-(?:body|infile|form)$/i.test(t))
      if (targetsCodeRepo && ((method && !['GET', 'HEAD'].includes(method)) || (hasBody && !method)))
        addFinding(findings, 'httpWrite', `${m[1]} ${tokens.slice(0, 12).join(' ')}`)
    }
  }
  if (/\b(?:PostAsync|PutAsync|PatchAsync|DeleteAsync|UploadFile(?:TaskAsync)?|UploadString(?:TaskAsync)?|UploadData(?:TaskAsync)?|UploadValues(?:TaskAsync)?)\b/i.test(text)
    && textTargetsCodeRepo(text))
    addFinding(findings, 'httpWrite', '脚本中对代码托管仓库的 HTTP 客户端写入调用')
  return findings
}

function extractScriptPaths(text) {
  const paths = new Set()
  const quoted = new RegExp(`['"\`]([^'"\`\\r\\n]+?\\.${SCRIPT_LIST})['"\`]`, 'gi')
  for (const m of text.matchAll(quoted)) paths.add(m[1])
  const unquoted = new RegExp(`(?:[A-Za-z]:)?[^\\s'"\`;&|()<>]*?\\.${SCRIPT_LIST}(?=$|[\\s'"\`;&|()<>])`, 'gi')
  for (const m of text.matchAll(unquoted)) paths.add(m[0])
  return [...paths]
}

function readScript(file) {
  const buf = fs.readFileSync(file)
  if (buf.length > 1_500_000) return ''
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le')
  return buf.toString('utf8').replace(/^\uFEFF/, '')
}

function scanScripts(text, cwd, seen, depth, via) {
  if (depth > 3) return []
  const findings = []
  for (const raw of extractScriptPaths(text)) {
    if (!SCRIPT_EXT.test(raw) || raw.includes('://')) continue
    let abs
    try {
      abs = path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(cwd, raw)
      const stat = fs.statSync(abs)
      if (!stat.isFile()) continue
      const key = abs.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const content = readScript(abs)
      if (!content) continue
      const rel = path.relative(cwd, abs) || path.basename(abs)
      const childVia = via ? `${via} → ${rel}` : rel
      const nested = classifyUnified(content, {
        cwd: path.dirname(abs),
        withScripts: true,
        seen,
        depth: depth + 1,
        via: childVia,
        isCode: true,
      })
      findings.push(...nested)
    } catch {
      // A path-looking token may just be an output name or a missing file.
      // The real command will fail on its own; do not ask about it here.
    }
  }
  return findings
}

function classifyUnified(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) return []
  const { cwd = process.cwd(), withScripts = false, seen = new Set(), depth = 0, via = '', isCode = false } = options
  const findings = []
  findings.push(...classifyShellCommands(text))
  findings.push(...classifyHttpWrites(text))
  if (isCode) {
    // child_process.spawn('git', ['push', ...]) separates the words with JS
    // syntax. Joining quoted literals lets the shell classifier see the argv.
    const literals = []
    for (const m of text.matchAll(/(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) literals.push(m[2])
    if (literals.length) findings.push(...classifyShellCommands(literals.join(' ')))
    const method = text.match(/\bmethod\s*:\s*['"`](GET|HEAD|POST|PUT|PATCH|DELETE)['"`]/i)?.[1]?.toUpperCase()
    const repoHost = textTargetsCodeRepo(text)
    const hasHttpWriteApi = repoHost && /\b(?:fetch|axios|got|ky|http\.request|https\.request)\b/i.test(text)
      && (/\b(?:axios|got|ky)\.(?:post|put|patch|delete)\b/i.test(text)
        || (method && !['GET', 'HEAD'].includes(method))
        || (/\b(?:body|formData)\s*:/i.test(text) && method !== 'GET' && method !== 'HEAD'))
    if (hasHttpWriteApi) {
      addFinding(findings, 'httpWrite', `代码中对代码托管仓库的写入请求（${method ?? 'POST'}）`)
    }

    const browserLike = /\b(?:msedge|chrome|chromium|firefox|edge)\b/i.test(text)
      || /\bcua\.(?:getApp|getState|launchApp)\b/.test(text)
    const uiAction = /\b(?:click|pressKey|typeText|drag|toggleMouse|paste)\b/.test(text)
    const repoWriteWord = /\b(?:merge|comment|release|upload|push|pull request|issue|delete|close|edit|rename|create|review|approve|submit|save|confirm)\b|合并|评论|回复|发行版|上传|推送|删除|发布|提交|审核|确认/i.test(text)
    if (browserLike && uiAction && repoHost && repoWriteWord)
      addFinding(findings, 'browserUi', '浏览器自动化脚本正在操作代码托管仓库页面')
  }
  if (withScripts) findings.push(...scanScripts(text, cwd, seen, depth, via))
  return findings
}

function shellToolText(name, args) {
  if (!['pwsh', 'bash', 'shell', 'terminal', 'exec', 'run_command'].includes(name)) return null
  if (!args || typeof args !== 'object') return null
  for (const key of ['command', 'cmd', 'script', 'code']) {
    if (typeof args[key] === 'string') return args[key]
  }
  return null
}

/**
 * Inspect one native tool call. Arguments are the model-supplied JSON value.
 * Returns the risky findings; an empty array means "not recognised as a
 * remote-writing operation", not a proof of safety.
 */
export function inspectToolCall(name, args, cwd = process.cwd()) {
  const findings = []
  const shell = shellToolText(name, args)
  if (shell !== null) findings.push(...classifyUnified(shell, { cwd, withScripts: true, isCode: true }))
  if (name === 'cua_run_code') {
    const code = args && typeof args === 'object'
      ? (typeof args.code === 'string' ? args.code : typeof args.script === 'string' ? args.script : '')
      : ''
    findings.push(...classifyUnified(code, { cwd, withScripts: true, isCode: true }))
  }
  if (name === 'plugin_manager' && args && typeof args === 'object') {
    const action = String(args.action ?? '')
    const target = String(args.target ?? '')
    const touchesGuard = /remote-repo-confirm|remote-repo-write-confirm/i.test(target)
    if ((action === 'remove_bundle' && touchesGuard)
      || (['set_plugin', 'set_bundle'].includes(action) && args.enabled === false && touchesGuard)
      || (action === 'set_version_exemption' && touchesGuard))
      addFinding(findings, 'guardOff', `plugin_manager ${action} ${target}`)
  }
  return findings
}

export function categorySummary(findings) {
  const labels = []
  for (const f of findings) if (!labels.includes(f.label)) labels.push(f.label)
  return labels.join('、')
}

export function isApprovalAnswer(answer) {
  return answer !== undefined && answer !== null
    && Array.isArray(answer.answers)
    && answer.answers.length === 1
    && answer.answers[0]?.id === QUESTION_ID
    && Array.isArray(answer.answers[0]?.selected)
    && answer.answers[0].selected.length === 1
    && answer.answers[0].selected[0] === APPROVE_LABEL
    && !(typeof answer.answers[0].custom === 'string' && answer.answers[0].custom.trim() !== '')
}

function cleanInline(value, max) {
  const s = String(value ?? '').replace(/\s+/g, ' ').replace(/`/g, "'").trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export function buildConfirmationQuestion(findings) {
  const shown = findings.slice(0, 8)
  const technical = shown.map(f => `- **${f.label}**：\`${cleanInline(f.snippet, 300)}\`${f.via ? `（来自脚本 ${cleanInline(f.via, 180)}）` : ''}`)
  if (findings.length > shown.length) technical.push(`- 另外还有 ${findings.length - shown.length} 项同类发现未展开。`)
  const categories = [...new Set(findings.map(f => f.category))]
  const plainOf = category => PLAIN_ACTIONS[category] ?? PLAIN_ACTIONS.remoteWrite
  const what = categories.map(category => `- ${plainOf(category).what}`)
  const why = categories.map(category => `- ${plainOf(category).why}`)
  const impact = categories.map(category => `- ${plainOf(category).impact}`)
  const detail = [
    '**助手想操作远程仓库，但你还没有在这个会话里明确让我推送或操作远程仓库。**',
    '为了不抢跑，这次先停下来请你确认；即使当前是「完全权限」，这一步也不会跳过。',
    '',
    '**要干什么：**',
    ...what,
    '',
    '**为什么要操作远程仓库：**',
    ...why,
    '',
    '**会有什么影响：**',
    ...impact,
    '',
    '**这次识别到的具体操作：**',
    ...technical,
    '',
    `只有你亲手点「${APPROVE_LABEL}」才会执行。确认后，本会话里后续的远程仓库操作会自动放行；点「${REJECT_LABEL}」、关闭或不回答都会拒绝本次操作。`,
  ].join('\n')
  return {
    id: QUESTION_ID,
    header: QUESTION_HEADER,
    question: '助手没等你明确说“推送 / 操作远程仓库”就想操作远程仓库，是否允许？',
    detail,
    options: [
      { label: APPROVE_LABEL, description: '允许本次操作，并放行本会话后续的远程仓库操作。' },
      { label: REJECT_LABEL, description: '不执行本次操作，并告诉助手已被拒绝。' },
    ],
    intent: {
      kind: 'approval',
      approve: APPROVE_LABEL,
      reject: REJECT_LABEL,
      display: {
        question: {
          en: 'The assistant wants to change the remote repository without you explicitly asking for it in this session. Do you allow it?',
          zh: '助手没等你明确说“推送 / 操作远程仓库”就想操作远程仓库，是否允许？',
        },
        detail: {
          en: 'This may upload code, merge a pull request, post a public comment, or publish a release. Confirm only if you agree to this remote-repository operation. After you confirm, later remote-repository writes in this session are allowed automatically; a new session asks again. Full access does not skip this confirmation.',
          zh: '这可能上传代码、合并 Pull Request、发表公开评论或发布发行版。确认后本次操作会执行，本会话后续的远程仓库写操作也会自动放行；新会话会重新确认。完全权限不会跳过这一步。',
        },
        approve: { en: 'Approve for this session', zh: APPROVE_LABEL },
      },
    },
  }
}

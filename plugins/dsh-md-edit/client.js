/**
 * Browser half of the Markdown preview editor and the merged file-tree drag
 * references feature (formerly the separate dsh-tree-drag bundle).
 *
 * It registers one document implementation for `.md`/`.markdown` in the right
 * Sidebar with two modes:
 *
 *   preview — the rendered document is the editor: click into any text and type.
 *             Every unused block keeps its original source bytes; only a block
 *             whose rendered DOM actually changed is serialized back to Markdown.
 *   code    — the raw Markdown source, read-only.
 *
 * Styling inherits the host theme: the container uses the document-preview
 * background and label token pair, and no rule sets a hard-coded light surface.
 * The file-tree drag feature keeps its original selectors and event listeners
 * and registers its composer drop target from the same apply() call.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-md-edit',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace and the implementation id used as the document slot key. */
    const NS = 'mdEdit'
    const BODY_ID = '@local/dsh-md-edit/markdown'

    const EN = {
      'viewer.label': 'Markdown preview and edit',
      'mode.preview': 'Preview',
      'mode.edit': 'Edit',
      'mode.code': 'Code',
      'action.save': 'Save',
      'action.reload': 'Reload',
      'action.overwrite': 'Overwrite',
      'action.retry': 'Retry',
      'state.loading': 'Loading...',
      'state.saved': 'Saved',
      'state.dirty': 'Unsaved changes',
      'state.saving': 'Saving...',
      'state.conflict': 'The file changed on disk since it was opened.',
      'state.failed': 'Could not open this file.',
      'state.saveFailed': 'Save failed',
      'state.unavailable': 'Editing needs the DSH host route, which this page cannot reach.',
    }

    const ZH = {
      'viewer.label': 'Markdown 预览编辑',
      'mode.preview': '预览',
      'mode.edit': '编辑',
      'mode.code': '代码',
      'action.save': '保存',
      'action.reload': '重新载入',
      'action.overwrite': '覆盖保存',
      'action.retry': '重试',
      'state.loading': '正在载入...',
      'state.saved': '已保存',
      'state.dirty': '有未保存的修改',
      'state.saving': '保存中...',
      'state.conflict': '文件在打开后被其他程序改动过。',
      'state.failed': '无法打开这个文件。',
      'state.saveFailed': '保存失败',
      'state.unavailable': '编辑需要 DSH 宿主路由，当前页面无法访问。',
    }

    let activeLocale = 'zh'
    /** Read one UI label from the active locale dictionary. @param key - dictionary key. @returns the label. */
    function translate(key) {
      const dictionary = activeLocale === 'en' ? EN : ZH
      return dictionary[key] === undefined ? key : dictionary[key]
    }

    // ---------------------------------------------------------------- markdown

    /** Escape text for HTML text and attribute positions. */
    function esc(value) {
      return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
    }

    /** Reference definitions for the document currently being rendered. */
    let activeRefs = new Map()

    /** One reference definition line: `[id]: destination  "title"`. */
    const REFERENCE_DEFINITION = /^\s{0,3}\[([^\]]+)\]:\s*(\S+)(?:\s+["'(]([^"')]*)["')])?\s*$/

    /** Normalize one reference label for lookup. */
    function referenceKey(label) {
      return String(label).trim().replace(/\s+/g, ' ').toLowerCase()
    }

    /**
     * Render one inline span: code, escapes, raw inline HTML, images, links,
     * reference links, autolinks, entities, then emphasis over the remainder.
     */
    function inline(text) {
      const stash = []
      const keep = (value) => {
        stash.push(value)
        return '\u0000' + String(stash.length - 1) + '\u0000'
      }
      const restore = (value) => String(value).replace(/\u0000(\d+)\u0000/g, (_match, index) => {
        const kept = stash[Number(index)]
        return kept === undefined ? '' : kept
      })
      let value = String(text)
      value = value.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_match, _ticks, body) => (
        keep('<code>' + esc(String(body).replace(/^ (.*) $/, '$1')) + '</code>')
      ))
      value = value.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, (_match, character) => keep(esc(character)))
      value = value.replace(/<\/?[a-zA-Z][^<>]*>|<!--[\s\S]*?-->/g, (match) => keep(match))
      value = value.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g, (_match, alt, source, title) => (
        keep('<img src="' + esc(source) + '" alt="' + esc(alt) + '"'
          + (title === undefined ? '' : ' title="' + esc(title) + '"') + '>')
      ))
      value = value.replace(/\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g, (_match, label, href, title) => (
        keep('<a href="' + esc(href) + '"'
          + (title === undefined ? '' : ' title="' + esc(title) + '"') + '>' + inline(restore(label)) + '</a>')
      ))
      value = value.replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, (match, alt, id) => {
        const target = activeRefs.get(referenceKey(id === '' ? alt : id))
        return target === undefined ? match : keep('<img src="' + esc(target) + '" alt="' + esc(alt) + '">')
      })
      value = value.replace(/\[([^\]]*)\]\[([^\]]*)\]/g, (match, label, id) => {
        const target = activeRefs.get(referenceKey(id === '' ? label : id))
        return target === undefined ? match : keep('<a href="' + esc(target) + '">' + inline(restore(label)) + '</a>')
      })
      value = value.replace(/<((?:https?|mailto):[^<>\s]+)>/g, (_match, url) => (
        keep('<a href="' + esc(url) + '">' + esc(url) + '</a>')
      ))
      // Character references are authored HTML, not text to escape.
      value = value.replace(/&(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});/g, (match) => keep(match))
      value = esc(value)
      value = value
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_]+)__/g, '<strong>$1</strong>')
        .replace(/~~([^~]+)~~/g, '<del>$1</del>')
        .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>')
        .replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>')
        .replace(/ {2,}\n/g, '<br>\n')
      return restore(value)
    }

    /** True for a line that starts an HTML block rather than an autolink. */
    function isHtmlBlockStart(line) {
      return /^\s{0,3}<(?![a-zA-Z][a-zA-Z0-9+.-]*:)[a-zA-Z!/]/.test(line)
    }

    /** True when the line opens a block that ends a running paragraph. */
    function startsBlock(line) {
      return /^\s{0,3}(#{1,6}\s|`{3,}|~{3,}|>|([-*+]|\d{1,9}[.)])\s)/.test(line)
        || /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)
        || isHtmlBlockStart(line)
    }

    /** Split one table row on unescaped pipes. */
    function splitRow(line) {
      let source = line.trim()
      if (source.startsWith('|')) source = source.slice(1)
      if (source.endsWith('|')) source = source.slice(0, -1)
      const cells = []
      let current = ''
      for (let index = 0; index < source.length; index += 1) {
        const character = source[index]
        if (character === '\\' && source[index + 1] === '|') {
          current += '|'
          index += 1
          continue
        }
        if (character === '|') {
          cells.push(current)
          current = ''
          continue
        }
        current += character
      }
      cells.push(current)
      return cells.map(cell => cell.trim())
    }

    /** Render one GFM table starting at `start`. */
    function parseTable(lines, start) {
      const header = splitRow(lines[start])
      const align = splitRow(lines[start + 1]).map((cell) => {
        const left = cell.startsWith(':')
        const right = cell.endsWith(':')
        if (left && right) return 'center'
        if (right) return 'right'
        return left ? 'left' : ''
      })
      const rows = []
      let index = start + 2
      while (index < lines.length && lines[index].includes('|') && !/^\s*$/.test(lines[index])) {
        rows.push(splitRow(lines[index]))
        index += 1
      }
      const styleOf = column => (align[column] === undefined || align[column] === '' ? '' : ' style="text-align:' + align[column] + '"')
      let html = '<table><thead><tr>'
      header.forEach((cell, column) => { html += '<th' + styleOf(column) + '>' + inline(cell) + '</th>' })
      html += '</tr></thead><tbody>'
      for (const row of rows) {
        html += '<tr>'
        header.forEach((_cell, column) => { html += '<td' + styleOf(column) + '>' + inline(row[column] === undefined ? '' : row[column]) + '</td>' })
        html += '</tr>'
      }
      return { html: html + '</tbody></table>', next: index }
    }

    /** Render a list (and any nested lists) starting at `start`. */
    function parseList(lines, start) {
      const first = /^(\s{0,3})([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(lines[start])
      const indent = first[1].length
      const ordered = /^\d/.test(first[2])
      const itemStart = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
      const items = []
      let index = start
      while (index < lines.length) {
        const line = lines[index]
        if (/^\s*$/.test(line)) {
          index += 1
          continue
        }
        const marker = itemStart.exec(line)
        const lineIndent = marker === null ? /^\s*/.exec(line)[0].length : marker[1].length
        if (marker !== null && lineIndent <= indent + 1) {
          items.push({ lines: [marker[3]] })
          index += 1
          continue
        }
        if (lineIndent > indent && items.length > 0) {
          items[items.length - 1].lines.push(line.slice(Math.min(lineIndent, indent + 2)))
          index += 1
          continue
        }
        break
      }
      const tag = ordered ? 'ol' : 'ul'
      let html = '<' + tag + '>'
      for (const item of items) {
        let body = item.lines.length === 1
          ? inline(item.lines[0])
          : parseBlocks(item.lines).map(block => block.html).join('\n').replace(/^<p>([\s\S]*?)<\/p>/, '$1')
        const task = /^\[([ xX])\]\s+([\s\S]*)$/.exec(item.lines[0])
        if (task !== null) {
          body = '<span class="md-task">' + (task[1].toLowerCase() === 'x' ? '\u2611' : '\u2610') + '</span> ' + inline(task[2])
        }
        html += '<li>' + body + '</li>'
      }
      return { html: html + '</' + tag + '>', next: index }
    }

    /**
     * Collect top-level blocks with their source line ranges.
     * @param lines - source lines without line endings.
     * @returns one `{ html, start, end, kind }` per block; `end` is exclusive.
     */
    function collectBlocks(lines) {
      const out = []
      let index = 0
      const push = (html, start, end, kind) => out.push({ html, start, end, kind })
      while (index < lines.length) {
        const line = lines[index]
        if (/^\s*$/.test(line)) {
          index += 1
          continue
        }
        const start = index
        const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
        if (fence !== null) {
          const marker = fence[1][0] === '`' ? '`' : '~'
          const length = fence[1].length
          const closing = new RegExp('^\\s{0,3}' + (marker === '`' ? '`' : '~') + '{' + String(length) + ',}\\s*$')
          const info = fence[2].trim().split(/\s+/)[0]
          const body = []
          index += 1
          while (index < lines.length && !closing.test(lines[index])) {
            body.push(lines[index])
            index += 1
          }
          index += 1
          push('<pre class="md-code"><code' + (info === '' ? '' : ' class="md-lang-' + esc(info) + '"') + '>'
            + esc(body.join('\n')) + '</code></pre>', start, index, 'md')
          continue
        }
        const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
        if (heading !== null) {
          const level = heading[1].length
          push('<h' + String(level) + '>' + inline(heading[2]) + '</h' + String(level) + '>', start, index + 1, 'md')
          index += 1
          continue
        }
        if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
          push('<hr>', start, index + 1, 'md')
          index += 1
          continue
        }
        if (index + 1 < lines.length && /^\s{0,3}=+\s*$/.test(lines[index + 1])) {
          push('<h1>' + inline(line.trim()) + '</h1>', start, index + 2, 'md')
          index += 2
          continue
        }
        if (index + 1 < lines.length && /^\s{0,3}-{2,}\s*$/.test(lines[index + 1]) && !/^\s{0,3}([-*+]|\d)/.test(line)) {
          push('<h2>' + inline(line.trim()) + '</h2>', start, index + 2, 'md')
          index += 2
          continue
        }
        if (/^\s{0,3}>/.test(line)) {
          const quoted = []
          while (index < lines.length && /^\s{0,3}>/.test(lines[index])) {
            quoted.push(lines[index].replace(/^\s{0,3}>\s?/, ''))
            index += 1
          }
          push('<blockquote>' + parseBlocks(quoted).map(block => block.html).join('\n') + '</blockquote>', start, index, 'md')
          continue
        }
        if (/^\s{0,3}([-*+]|\d{1,9}[.)])\s+/.test(line)) {
          const list = parseList(lines, index)
          index = list.next
          push(list.html, start, index, 'md')
          continue
        }
        if (line.includes('|') && index + 1 < lines.length
          && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[index + 1])) {
          const table = parseTable(lines, index)
          index = table.next
          push(table.html, start, index, 'md')
          continue
        }
        if (isHtmlBlockStart(line)) {
          const block = []
          while (index < lines.length && !/^\s*$/.test(lines[index])) {
            block.push(lines[index])
            index += 1
          }
          push(block.join('\n'), start, index, 'html')
          continue
        }
        const paragraph = [line]
        index += 1
        while (index < lines.length && !/^\s*$/.test(lines[index]) && !startsBlock(lines[index])) {
          if (index + 1 < lines.length && /^\s{0,3}(=+|-{2,})\s*$/.test(lines[index + 1])) break
          paragraph.push(lines[index])
          index += 1
        }
        const rendered = inline(paragraph.join('\n'))
        const meaningful = rendered
          .replace(/<br\s*\/?>/gi, '')
          .replace(/&nbsp;|\u00a0/g, '')
          .replace(/<[^>]*>/g, '')
          .trim()
        if (meaningful === '') {
          // A spacer paragraph contributes no block, but its lines still belong to the source range.
          out.push({ html: '', start, end: index, kind: 'blank' })
          continue
        }
        push('<p>' + rendered + '</p>', start, index, 'md')
      }
      return out
    }

    /** Render block-level Markdown. @returns block objects. */
    function parseBlocks(lines) {
      return collectBlocks(lines)
    }

    /**
     * Parse one document into source lines and top-level blocks.
     * @param source - the whole file.
     * @returns `{ lines, blocks }`; blocks carry `html`, `start`, `end`, `kind`.
     */
    function renderDocument(source) {
      let text = String(source).replace(/\r\n?/g, '\n')
      const lines = text.split('\n')
      const blocks = []
      let bodyStart = 0
      const opening = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)
      if (opening !== null) {
        const frontmatterLines = opening[0].replace(/\n$/, '').split('\n').length
        blocks.push({
          html: '<details class="md-frontmatter"><summary>front matter</summary><pre>'
            + esc(opening[1]) + '</pre></details>',
          start: 0,
          end: frontmatterLines,
          kind: 'meta',
        })
        bodyStart = frontmatterLines
      }
      // Reference definitions may be declared below their use; keep line numbers stable.
      const definitions = new Map()
      for (let index = bodyStart; index < lines.length; index += 1) {
        const definition = REFERENCE_DEFINITION.exec(lines[index])
        if (definition === null) continue
        const key = referenceKey(definition[1])
        if (!definitions.has(key)) definitions.set(key, definition[2])
        lines[index] = ''
      }
      activeRefs = definitions
      const body = collectBlocks(lines.slice(bodyStart))
      for (const block of body) {
        if (block.html === '') continue
        blocks.push({ ...block, start: block.start + bodyStart, end: block.end + bodyStart })
      }
      return { lines, blocks }
    }

    /** Render one document to HTML text (kept for the package's own check). */
    function renderMarkdown(source) {
      return renderDocument(source).blocks.map(block => block.html).join('\n')
    }

    // ------------------------------------------------------------- local files

    /** Directory part of one absolute path, with forward slashes and a trailing slash. */
    function directoryOf(path) {
      const normalized = String(path).replace(/\\/g, '/')
      return normalized.replace(/\/[^/]*$/, '/')
    }

    /** Collapse `.` and `..` segments of a Windows or POSIX path. */
    function normalizePath(path) {
      const drive = /^[a-zA-Z]:/.test(path) ? path.slice(0, 2) : ''
      const rest = drive === '' ? path : path.slice(2)
      const parts = rest.split('/')
      const out = []
      for (const part of parts) {
        if (part === '' || part === '.') continue
        if (part === '..') {
          out.pop()
          continue
        }
        out.push(part)
      }
      return drive + '/' + out.join('/')
    }

    /**
     * Resolve one authored destination to a host path beside the document.
     * @returns an absolute host path, or null for remote, anchor, or empty values.
     */
    function resolveLocal(value, directory) {
      let target = String(value === null || value === undefined ? '' : value).trim()
      if (target === '' || target.startsWith('#')) return null
      if (target.startsWith('//')) return null
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) && !/^[a-zA-Z]:[\\/]/.test(target)) return null
      const hash = target.search(/[?#]/)
      if (hash !== -1) target = target.slice(0, hash)
      if (target === '') return null
      try {
        target = decodeURIComponent(target)
      } catch {
        // Keep the authored text when the escapes are malformed.
      }
      target = target.replace(/\\/g, '/')
      const absolute = /^[a-zA-Z]:\//.test(target) || target.startsWith('/')
        ? target
        : directory + target
      return normalizePath(absolute)
    }

    /** The authenticated file URL for one absolute host path, when this page has that route. */
    function fileUrlOf(path) {
      const base = document.baseURI
      if (!/^(https?|dsh-app):/i.test(base)) return null
      try {
        return new URL('api/file?path=' + encodeURIComponent(path), base).href
      } catch {
        return null
      }
    }

    // ---------------------------------------------------------------- DOM stage

    /** Element names that must never reach the page from an authored document. */
    const DROPPED = new Set([
      'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea',
      'select', 'option', 'link', 'meta', 'base', 'frame', 'frameset', 'noscript',
    ])

    /** Remove executable or page-breaking nodes and attributes from authored HTML. */
    function sanitize(root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
      const elements = []
      while (walker.nextNode()) elements.push(walker.currentNode)
      for (const element of elements) {
        if (DROPPED.has(element.tagName.toLowerCase())) {
          element.remove()
          continue
        }
        for (const attribute of Array.from(element.attributes)) {
          const attributeName = attribute.name.toLowerCase()
          if (attributeName.startsWith('on') || attributeName === 'srcdoc' || attributeName === 'formaction') {
            element.removeAttribute(attribute.name)
            continue
          }
          if ((attributeName === 'href' || attributeName === 'src' || attributeName === 'srcset')
            && /^\s*(javascript|vbscript|data:text\/html)/i.test(attribute.value)) {
            element.removeAttribute(attribute.name)
          }
        }
      }
    }

    /** Rewrite relative images into authenticated URLs, remembering the authored destination. */
    function rewriteUrls(root, directory) {
      for (const image of root.querySelectorAll('img[src]')) {
        const authored = image.getAttribute('src')
        const target = resolveLocal(authored, directory)
        const url = target === null ? null : fileUrlOf(target)
        if (url !== null) {
          image.setAttribute('data-md-src', authored)
          image.setAttribute('src', url)
        }
      }
      for (const source of root.querySelectorAll('source[srcset]')) {
        const authored = String(source.getAttribute('srcset'))
        source.setAttribute('data-md-srcset', authored)
        const entries = authored.split(',').map(entry => entry.trim()).filter(Boolean)
        source.setAttribute('srcset', entries.map((entry) => {
          const parts = entry.split(/\s+/)
          const target = resolveLocal(parts[0], directory)
          const url = target === null ? null : fileUrlOf(target)
          return (url === null ? parts[0] : url) + (parts.length > 1 ? ' ' + parts.slice(1).join(' ') : '')
        }).join(', '))
      }
    }

    /** Strip activation from every authored link: the preview never navigates. */
    function neutralizeLinks(root) {
      for (const anchor of root.querySelectorAll('a')) {
        const href = anchor.getAttribute('href')
        if (href !== null) anchor.setAttribute('data-md-href', href)
        anchor.removeAttribute('href')
        anchor.removeAttribute('target')
        anchor.removeAttribute('rel')
        anchor.setAttribute('tabindex', '-1')
        anchor.setAttribute('data-md-link', '')
      }
    }

    /**
     * Render one document into a live container: parse, sanitize, rewrite, attach.
     * Each top-level block becomes a section so an edited block can be written back
     * without touching the source of the blocks around it.
     */
    function paintDocument(container, model) {
      const holder = document.createElement('template')
      holder.innerHTML = model.blocks.map((block, index) => (
        '<section class="md-block md-' + block.kind + '" data-i="' + String(index) + '">' + block.html + '</section>'
      )).join('')
      sanitize(holder.content)
      neutralizeLinks(holder.content)
      rewriteUrls(holder.content, model.directory)
      for (const element of holder.content.querySelectorAll('pre, img, section.md-meta')) {
        element.setAttribute('contenteditable', 'false')
      }
      container.replaceChildren(holder.content)
      for (const section of container.querySelectorAll('section.md-block')) {
        const index = Number(section.getAttribute('data-i'))
        const block = model.blocks[index]
        if (block !== undefined) block.baseHtml = section.innerHTML
      }
    }

    // -------------------------------------------------------------- serializers

    /** Attributes of one element as name/value pairs, for both a browser and a stub. */
    function attributePairs(element) {
      const attributes = element.attributes
      const pairs = []
      if (attributes === undefined || attributes === null) return pairs
      if (typeof attributes.length === 'number') {
        for (let index = 0; index < attributes.length; index += 1) {
          const attribute = attributes[index]
          if (attribute !== undefined && attribute !== null && typeof attribute.name === 'string') {
            pairs.push([attribute.name, attribute.value])
          }
        }
        return pairs
      }
      for (const name of Object.keys(attributes)) pairs.push([name, attributes[name]])
      return pairs
    }

    /** Text content of one node without a DOM dependency. */
    function textOf(node) {
      if (node.nodeType === 3) return String(node.nodeValue === undefined || node.nodeValue === null ? '' : node.nodeValue)
      let text = ''
      for (const child of Array.from(node.childNodes === undefined ? [] : node.childNodes)) text += textOf(child)
      return text
    }

    /** First element child of one node. */
    function firstElement(node) {
      for (const child of Array.from(node.childNodes === undefined ? [] : node.childNodes)) {
        if (child.nodeType === 1) return child
      }
      return null
    }

    const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

    /** Serialize one DOM subtree back to authored HTML. */
    function serializeRawNode(node) {
      if (node === undefined || node === null) return ''
      if (node.nodeType === 3) return esc(node.nodeValue)
      if (node.nodeType !== 1) return ''
      const name = node.nodeName.toLowerCase()
      const authoredSrc = typeof node.getAttribute === 'function' ? node.getAttribute('data-md-src') : null
      const authoredSrcset = typeof node.getAttribute === 'function' ? node.getAttribute('data-md-srcset') : null
      const authoredHref = typeof node.getAttribute === 'function' ? node.getAttribute('data-md-href') : null
      const parts = []
      for (const [attributeName, value] of attributePairs(node)) {
        if (attributeName.startsWith('data-md-') || attributeName === 'contenteditable') continue
        if (attributeName === 'src' && authoredSrc !== null) {
          parts.push('src="' + esc(authoredSrc) + '"')
          continue
        }
        if (attributeName === 'srcset' && authoredSrcset !== null) {
          parts.push('srcset="' + esc(authoredSrcset) + '"')
          continue
        }
        if (attributeName === 'href' && authoredHref !== null) {
          parts.push('href="' + esc(authoredHref) + '"')
          continue
        }
        parts.push(attributeName + '="' + esc(value) + '"')
      }
      if (authoredHref !== null && !parts.some(part => part.startsWith('href='))) {
        parts.push('href="' + esc(authoredHref) + '"')
      }
      const open = '<' + name + (parts.length === 0 ? '' : ' ' + parts.join(' ')) + '>'
      if (VOID_TAGS.has(name)) return open
      let children = ''
      for (const child of Array.from(node.childNodes === undefined ? [] : node.childNodes)) children += serializeRawNode(child)
      return open + children + '</' + name + '>'
    }

    /** Serialize one inline node back to Markdown. */
    function serializeInline(node) {
      if (node === undefined || node === null) return ''
      if (node.nodeType === 3) return String(node.nodeValue === undefined || node.nodeValue === null ? '' : node.nodeValue)
      if (node.nodeType !== 1) return ''
      const name = node.nodeName.toLowerCase()
      const children = () => Array.from(node.childNodes === undefined ? [] : node.childNodes).map(serializeInline).join('')
      switch (name) {
        case 'strong': case 'b': return '**' + children() + '**'
        case 'em': case 'i': return '*' + children() + '*'
        case 'del': case 's': case 'strike': return '~~' + children() + '~~'
        case 'code': return '`' + textOf(node) + '`'
        case 'a': {
          const href = typeof node.getAttribute === 'function'
            ? (node.getAttribute('data-md-href') === null ? node.getAttribute('href') : node.getAttribute('data-md-href'))
            : null
          return '[' + children() + '](' + (href === null ? '' : href) + ')'
        }
        case 'img': {
          const source = typeof node.getAttribute === 'function'
            ? (node.getAttribute('data-md-src') === null ? node.getAttribute('src') : node.getAttribute('data-md-src'))
            : null
          const alt = typeof node.getAttribute === 'function' ? node.getAttribute('alt') : null
          return '![' + (alt === null ? '' : alt) + '](' + (source === null ? '' : source) + ')'
        }
        case 'br': return '  \n'
        case 'span': return children()
        default: return serializeRawNode(node)
      }
    }

    /** Serialize one list back to Markdown, keeping nesting by indentation. */
    function serializeList(list, indent) {
      const prefix = indent === undefined ? '' : indent
      const ordered = list.nodeName.toLowerCase() === 'ol'
      const lines = []
      let counter = 0
      for (const child of Array.from(list.childNodes === undefined ? [] : list.childNodes)) {
        if (child.nodeType !== 1 || child.nodeName.toLowerCase() !== 'li') continue
        counter += 1
        const marker = ordered ? String(counter) + '. ' : '- '
        let content = ''
        const nested = []
        for (const part of Array.from(child.childNodes === undefined ? [] : child.childNodes)) {
          if (part.nodeType === 1 && /^(ul|ol)$/i.test(part.nodeName)) {
            nested.push(part)
            continue
          }
          if (part.nodeType === 1 && part.nodeName.toLowerCase() === 'p') {
            content += Array.from(part.childNodes).map(serializeInline).join('')
            continue
          }
          content += serializeInline(part)
        }
        lines.push(prefix + marker + content.trim())
        for (const sub of nested) lines.push(serializeList(sub, prefix + '  '))
      }
      return lines.join('\n')
    }

    /** Serialize one table back to a GFM table. */
    function serializeTable(table) {
      const rows = []
      const collect = (node) => {
        for (const child of Array.from(node.childNodes === undefined ? [] : node.childNodes)) {
          if (child.nodeType !== 1) continue
          const name = child.nodeName.toLowerCase()
          if (name === 'tr') {
            const cells = []
            for (const cell of Array.from(child.childNodes)) {
              if (cell.nodeType !== 1) continue
              const cellName = cell.nodeName.toLowerCase()
              if (cellName !== 'td' && cellName !== 'th') continue
              const value = Array.from(cell.childNodes).map(serializeInline).join('').trim()
              cells.push(value.replace(/\|/g, '\\|'))
            }
            rows.push(cells)
            continue
          }
          collect(child)
        }
      }
      collect(table)
      if (rows.length === 0) return ''
      const header = rows[0]
      const lines = ['| ' + header.join(' | ') + ' |', '| ' + header.map(() => '---').join(' | ') + ' |']
      for (const row of rows.slice(1)) {
        while (row.length < header.length) row.push('')
        lines.push('| ' + row.join(' | ') + ' |')
      }
      return lines.join('\n')
    }

    /**
     * Serialize one changed block back to Markdown source.
     * @param section - the block's wrapper element in the live preview.
     * @param block - the parsed block (`kind` decides raw HTML or Markdown output).
     * @returns the replacement source text for that block.
     */
    function serializeBlock(section, block) {
      if (block !== undefined && block.kind === 'html') {
        return Array.from(section.childNodes === undefined ? [] : section.childNodes).map(serializeRawNode).join('')
      }
      const first = firstElement(section)
      if (first === null) return ''
      const name = first.nodeName.toLowerCase()
      const inlineContent = () => Array.from(first.childNodes === undefined ? [] : first.childNodes).map(serializeInline).join('')
      if (/^h[1-6]$/.test(name)) return '#'.repeat(Number(name[1])) + ' ' + inlineContent()
      if (name === 'p') return inlineContent()
      if (name === 'hr') return '---'
      if (name === 'pre') {
        const code = firstElement(first)
        const language = code === null ? '' : String(code.className || '').replace(/^.*md-lang-/, '')
        return '```' + language + '\n' + textOf(first).replace(/\n$/, '') + '\n```'
      }
      if (name === 'blockquote') {
        const inner = Array.from(first.childNodes === undefined ? [] : first.childNodes)
          .map(child => (child.nodeType === 1 && child.nodeName.toLowerCase() === 'p'
            ? Array.from(child.childNodes).map(serializeInline).join('')
            : serializeRawNode(child)))
          .join('\n')
        return inner.split('\n').map(line => '> ' + line).join('\n')
      }
      if (name === 'ul' || name === 'ol') return serializeList(first)
      if (name === 'table') return serializeTable(first)
      return Array.from(section.childNodes).map(serializeRawNode).join('')
    }

    /**
     * Rebuild the whole file from the live preview: unchanged blocks reuse their
     * original source bytes, changed blocks are serialized from the DOM.
     */
    function buildSource(container, model) {
      const sections = new Map()
      for (const section of container.querySelectorAll('section.md-block')) {
        sections.set(Number(section.getAttribute('data-i')), section)
      }
      const out = []
      let cursor = 0
      for (let index = 0; index < model.blocks.length; index += 1) {
        const block = model.blocks[index]
        if (block.start > cursor) out.push(...model.lines.slice(cursor, block.start))
        const section = sections.get(index)
        let source
        if (section === undefined) source = ''
        else if (section.innerHTML === block.baseHtml) source = model.lines.slice(block.start, block.end).join('\n')
        else source = serializeBlock(section, block)
        if (source !== '') out.push(...source.split('\n'))
        cursor = Math.max(cursor, block.end)
      }
      if (cursor < model.lines.length) out.push(...model.lines.slice(cursor))
      return out.join('\n')
    }

    // ------------------------------------------------------------------ routes

    /** One host route URL, or null when this page has no HTTP base. */
    function routeUrl(name) {
      try {
        return new URL('md-edit/' + name, document.baseURI).href
      } catch {
        return null
      }
    }

    /** Call one host route and return its JSON payload; rejects with a coded error. */
    async function callRoute(name, body) {
      const url = routeUrl(name)
      if (url === null) {
        const error = new Error(translate('state.unavailable'))
        error.code = 'unavailable'
        throw error
      }
      const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const error = new Error(payload !== null && typeof payload.message === 'string' ? payload.message : 'HTTP ' + String(response.status))
        error.code = payload !== null && typeof payload.code === 'string' ? payload.code : undefined
        throw error
      }
      return payload === null ? {} : payload
    }

    // --------------------------------------------------------------------- CSS

    const CSS = `
.md-edit { display: flex; flex-direction: column; height: 100%; min-height: 0;
  color: var(--dsw-alias-label-document-preview, inherit);
  background: var(--dsw-alias-bg-document-preview, transparent);
  /* The document surface inherits pre-wrap from the owner; prose whitespace must collapse. */
  white-space: normal; overflow-wrap: anywhere;
  font-family: var(--dsw-font-family, inherit); }
.md-edit-bar { display: flex; align-items: center; gap: 6px; flex: 0 0 auto;
  padding: 6px 10px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.28)); }
.md-edit-bar button { font: inherit; font-size: 12px; line-height: 1.4; padding: 3px 10px;
  border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.35));
  background: transparent; color: inherit; cursor: pointer; }
.md-edit-bar button[aria-pressed="true"] { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,.18)); }
.md-edit-bar button:disabled { opacity: .45; cursor: default; }
.md-edit-state { margin-left: auto; font-size: 12px; opacity: .72; }
.md-edit-notice { display: flex; align-items: center; gap: 8px; flex: 0 0 auto;
  padding: 6px 10px; font-size: 12px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.28)); }
.md-edit-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.md-edit-preview { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 12px 16px 48px;
  font-size: 14px; line-height: 1.7; word-wrap: break-word; outline: none; }
.md-edit-preview .md-block { outline: none; }
.md-edit-preview img { max-width: 100%; height: auto; }
.md-edit-preview p { margin: 0 0 .8em; }
.md-edit-preview h1, .md-edit-preview h2, .md-edit-preview h3,
.md-edit-preview h4, .md-edit-preview h5, .md-edit-preview h6 { margin: 1.2em 0 .5em; line-height: 1.3; font-weight: 600; }
.md-edit-preview h1 { font-size: 1.6em; } .md-edit-preview h2 { font-size: 1.35em; }
.md-edit-preview h3 { font-size: 1.15em; } .md-edit-preview h4 { font-size: 1em; }
.md-edit-preview ul, .md-edit-preview ol { margin: 0 0 .8em; padding-left: 1.6em; }
.md-edit-preview li { margin: .2em 0; }
.md-edit-preview blockquote { margin: 0 0 .8em; padding-left: 12px;
  border-left: 3px solid var(--dsw-alias-border-l3, rgba(128,128,128,.4));
  color: var(--dsw-alias-label-secondary, inherit); }
.md-edit-preview code { font-family: var(--dsw-font-markdown-code, ui-monospace, monospace); font-size: .92em;
  background: var(--dsw-alias-markdown-inline-code, rgba(128,128,128,.16)); border-radius: 4px; padding: .1em .35em; }
.md-edit-preview pre { margin: 0 0 .9em; padding: 10px 12px; overflow: auto; border-radius: 6px;
  white-space: pre; overflow-wrap: normal;
  background: var(--dsw-alias-markdown-code-block, rgba(128,128,128,.12)); }
.md-edit-preview pre code { background: transparent; padding: 0; font-size: 12.5px; white-space: pre; }
.md-edit-preview table { border-collapse: collapse; margin: 0 0 .9em; max-width: 100%; }
.md-edit-preview th, .md-edit-preview td { border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.3));
  padding: 5px 10px; text-align: left; vertical-align: middle; }
.md-edit-preview th { font-weight: 600; }
.md-edit-preview hr { border: 0; border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,.3)); margin: 1.2em 0; }
.md-edit-preview a { color: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: default; }
.md-edit-preview .md-task { margin-right: 2px; }
.md-edit-preview .md-frontmatter { margin: 0 0 .9em; font-size: 12px; opacity: .8; }
.md-edit-code { flex: 1 1 auto; min-height: 0; width: 100%; box-sizing: border-box; margin: 0;
  overflow: auto; padding: 12px 16px 48px; border: 0; outline: none; resize: none;
  white-space: pre-wrap; overflow-wrap: normal; color: inherit; background: transparent;
  font-family: var(--dsw-font-markdown-code, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12.5px; line-height: 1.55; tab-size: 2; user-select: text; }
`

    // --------------------------------------------------------------- component

    /** Serialize the live preview into the current source text. */
    function currentSource(container, model) {
      return container === null ? model.lines.join('\n') : buildSource(container, model)
    }

    /**
     * One document body: the rendered preview is the editor, and a read-only
     * Code mode shows the source. Saves write the same file back.
     */
    function MarkdownBody(props) {
      const t = translate
      const resource = props.useResource === undefined ? undefined : props.useResource(props.resourceAddress)
      const absolutePath = resource !== undefined && resource.value !== undefined
        && typeof resource.value.absolutePath === 'string' ? resource.value.absolutePath : undefined
      const content = props.content
      const revision = content !== undefined && content.kind === 'renderer' ? content.revision : 0

      const [doc, setDoc] = React.useState({ phase: 'loading', text: '', lines: [], blocks: [], mtimeMs: 0, error: null })
      const [mode, setMode] = React.useState('preview')
      const [dirty, setDirty] = React.useState(false)
      const [status, setStatus] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const previewRef = React.useRef(null)
      const contentRef = React.useRef(content)
      contentRef.current = content

      const directory = absolutePath === undefined ? '' : directoryOf(absolutePath)

      const adopt = React.useCallback((text, mtimeMs) => {
        const model = renderDocument(text)
        setDoc({ phase: 'ready', text, lines: model.lines, blocks: model.blocks, mtimeMs, error: null })
      }, [])

      const load = React.useCallback(() => {
        if (absolutePath === undefined) return () => {}
        let cancelled = false
        setDoc(previous => ({ ...previous, phase: 'loading', error: null }))
        callRoute('open', { path: absolutePath }).then((payload) => {
          if (cancelled) return
          const text = String(payload.text === undefined ? '' : payload.text)
          const mtimeMs = Number(payload.mtimeMs === undefined ? 0 : payload.mtimeMs)
          adopt(text, mtimeMs)
          setDirty(false)
          const owner = contentRef.current
          if (owner !== undefined && owner.kind === 'renderer' && typeof owner.loaded === 'function') {
            owner.loaded(String(mtimeMs))
          }
        }).catch((error) => {
          if (cancelled) return
          const owner = contentRef.current
          if (owner !== undefined && owner.kind === 'text') {
            adopt(owner.text, 0)
            setDirty(false)
            return
          }
          if (owner !== undefined && owner.kind === 'renderer' && typeof owner.failed === 'function') owner.failed()
          setDoc({ phase: 'error', text: '', lines: [], blocks: [], mtimeMs: 0, error: error instanceof Error ? error.message : String(error) })
        })
        return () => { cancelled = true }
      }, [absolutePath, adopt])

      React.useEffect(() => load(), [load, revision])

      // Paint after every model change and whenever the preview becomes visible.
      React.useLayoutEffect(() => {
        const container = previewRef.current
        if (container === null || mode === 'code' || doc.phase !== 'ready') return
        paintDocument(container, { ...doc, directory })
      }, [doc, mode, directory])

      const save = React.useCallback(async (force) => {
        if (absolutePath === undefined || (doc.phase !== 'ready' && doc.phase !== 'readonly')) return
        const container = previewRef.current
        const text = mode === 'edit' && container !== null ? currentSource(container, doc) : doc.text
        setSaving(true)
        setStatus(null)
        try {
          const payload = await callRoute('save', { path: absolutePath, text, ifMtimeMs: doc.mtimeMs, force: force === true })
          adopt(text, Number(payload.mtimeMs === undefined ? doc.mtimeMs : payload.mtimeMs))
          setDirty(false)
          setStatus({ kind: 'saved' })
        } catch (error) {
          if (error !== null && typeof error === 'object' && error.code === 'changed-on-disk') setStatus({ kind: 'conflict' })
          else setStatus({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
        } finally {
          setSaving(false)
        }
      }, [absolutePath, adopt, doc, mode])

      const switchMode = React.useCallback((next) => {
        if (next === mode) return
        const container = previewRef.current
        if (mode === 'edit') {
          const text = container === null ? doc.text : currentSource(container, doc)
          if (text !== doc.text) {
            adopt(text, doc.mtimeMs)
            setDirty(true)
          }
        } else if (mode === 'code') {
          // Leaving Code: the textarea is the truth, so rebuild the blocks from it.
          adopt(doc.text, doc.mtimeMs)
        }
        setMode(next)
      }, [adopt, doc, mode])

      const onInput = React.useCallback(() => { setDirty(true) }, [])

      const onKeyDown = React.useCallback((event) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === 's' || event.key === 'S')) {
          event.preventDefault()
          event.stopPropagation()
          void save(false)
          return
        }
        if (mode !== 'edit') return
        // Enter inside the rendered document must not create stray blocks.
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          return
        }
        if (event.key === 'Enter' && event.shiftKey) {
          event.preventDefault()
          document.execCommand('insertHTML', false, '<br>')
        }
      }, [mode, save])

      const onPaste = React.useCallback((event) => {
        if (mode !== 'edit') return
        event.preventDefault()
        const text = event.clipboardData === null || event.clipboardData === undefined
          ? '' : event.clipboardData.getData('text/plain')
        if (text !== '') document.execCommand('insertText', false, text)
      }, [mode])

      const toolbar = h('div', { className: 'md-edit-bar' },
        h('button', {
          type: 'button',
          'aria-pressed': mode === 'preview' ? 'true' : 'false',
          onClick: () => switchMode('preview'),
        }, t('mode.preview')),
        h('button', {
          type: 'button',
          'aria-pressed': mode === 'edit' ? 'true' : 'false',
          onClick: () => switchMode('edit'),
          disabled: doc.phase === 'error' || doc.phase === 'loading',
        }, t('mode.edit')),
        h('button', {
          type: 'button',
          'aria-pressed': mode === 'code' ? 'true' : 'false',
          onClick: () => switchMode('code'),
          disabled: doc.phase === 'error' || doc.phase === 'loading',
        }, t('mode.code')),
        h('button', {
          type: 'button',
          onClick: () => { void save(false) },
          disabled: saving || !dirty || (doc.phase !== 'ready' && doc.phase !== 'readonly'),
        }, t('action.save')),
        h('span', { className: 'md-edit-state' },
          saving ? t('state.saving')
            : doc.phase === 'loading' ? t('state.loading')
              : status !== null && status.kind === 'saved' ? t('state.saved')
                : dirty ? t('state.dirty') : ''))

      const rows = []
      if (doc.phase === 'error') {
        rows.push(h('div', { key: 'error', className: 'md-edit-notice', role: 'alert' },
          h('span', null, t('state.failed') + ' ' + String(doc.error === null ? '' : doc.error)),
          h('button', { type: 'button', onClick: () => { void load() } }, t('action.retry'))))
      }
      if (status !== null && status.kind === 'conflict') {
        rows.push(h('div', { key: 'conflict', className: 'md-edit-notice', role: 'alert' },
          h('span', null, t('state.conflict')),
          h('button', { type: 'button', onClick: () => { void load() } }, t('action.reload')),
          h('button', { type: 'button', onClick: () => { void save(true) } }, t('action.overwrite'))))
      }
      if (status !== null && status.kind === 'error') {
        rows.push(h('div', { key: 'save-error', className: 'md-edit-notice', role: 'alert' },
          h('span', null, t('state.saveFailed') + ': ' + String(status.message))))
      }

      const body = mode === 'code'
        ? h('textarea', {
          className: 'md-edit-code',
          value: doc.text,
          spellCheck: false,
          readOnly: doc.phase !== 'ready' && doc.phase !== 'readonly',
          onChange: (event) => {
            const value = event.target.value
            setDoc(previous => ({ ...previous, text: value }))
            setDirty(true)
          },
        })
        : h('div', {
          className: 'md-edit-preview',
          ref: previewRef,
          contentEditable: mode === 'edit' && doc.phase === 'ready',
          suppressContentEditableWarning: true,
          spellCheck: false,
          onInput,
          onKeyDown,
          onPaste,
        })

      return h('div', { className: 'md-edit', onKeyDown },
        h('style', { key: 'md-edit-css' }, CSS),
        toolbar,
        ...rows,
        h('div', { className: 'md-edit-body' }, body))
    }

    // ------------------------------------------------------------------
    // File-tree drag references, merged in from the former dsh-tree-drag
    // bundle. The original module factory is kept as an IIFE so both
    // features share one DSH plugin without name collisions.
    // ------------------------------------------------------------------
    const treeDrag = (() => {
      const React = require('react');
      const h = React.createElement;
  
      /** Drag type carrying one tree row. The only transfer type this plugin accepts. */
      const MIME = 'application/x-dsh-tree-path';
      /** The sidebar file tree row; `data-files-entry` filters out the pane's path label. */
      const ROW_SELECTOR = '[data-files-entry][data-files-path]';
      /** The resident composer card, as the shipped attachment view addresses it. */
      const CARD_SELECTOR = '[data-composer-card]';
      /** Composer content root carrying the current session id. */
      const SESSION_SELECTOR = '[data-conversation-session]';
      /** Marks the stylesheet this plugin owns. */
      const STYLE_ATTRIBUTE = 'data-dsh-tree-drag-style';
  
      /** Report a refusal or an unexpected failure without breaking the drop. */
      function warn(...parts) {
        console.warn('[dsh-tree-drag]', ...parts);
      }
  
      /**
       * The nearest element matching `selector` along the composed event path.
       * The composed path sees through a shadow root, which retargets `target`.
       * @param event - any bubbling drag event.
       * @param selector - CSS selector to look for.
       * @returns the matching element, or null.
       */
      function elementInPath(event, selector) {
        const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
        for (const node of path) {
          if (node !== null && typeof node === 'object' && node.nodeType === 1
            && typeof node.matches === 'function' && node.matches(selector)) return node;
        }
        const target = event.target;
        if (target !== null && typeof target === 'object' && target.nodeType === 1
          && typeof target.closest === 'function') return target.closest(selector);
        return null;
      }
  
      /**
       * Whether a drag carries this plugin's reference payload.
       * @param transfer - drag data transfer.
       * @returns whether the custom MIME type is present.
       */
      function hasPathMime(transfer) {
        if (transfer === null || typeof transfer !== 'object') return false;
        const types = transfer.types;
        if (types === null || types === undefined) return false;
        const length = typeof types.length === 'number' ? types.length : 0;
        for (let index = 0; index < length; index += 1) {
          if (types[index] === MIME) return true;
        }
        return false;
      }
  
      /** Mark one sidebar row as draggable without disturbing an existing value. */
      function markRow(row) {
        if (row.getAttribute('draggable') !== 'true') row.setAttribute('draggable', 'true');
      }
  
      /** Mark a newly inserted subtree, which lazily expanded directories produce. */
      function markSubtree(node) {
        if (node === null || typeof node !== 'object' || node.nodeType !== 1) return;
        if (typeof node.matches === 'function' && node.matches(ROW_SELECTOR)) markRow(node);
        if (typeof node.querySelectorAll === 'function') {
          for (const row of node.querySelectorAll(ROW_SELECTOR)) markRow(row);
        }
      }
  
      /** Forward slashes for every workspace-path comparison and reference. */
      function toPosix(path) {
        return path.replace(/\\/g, '/');
      }
  
      /** Whether an absolute path is spelled with a Windows drive or UNC prefix. */
      function isWindowsPath(path) {
        return /^[A-Za-z]:\//.test(path) || path.startsWith('//');
      }
  
      /**
       * Strip the workspace root from an absolute path and normalize separators.
       * Windows roots compare case-insensitively; POSIX roots compare exactly.
       * @param root - the session's workspace root.
       * @param path - the dragged absolute path.
       * @returns the workspace-relative path, or undefined when outside the root.
       */
      function relativeToRoot(root, path) {
        const base = toPosix(root).replace(/\/+$/, '');
        const full = toPosix(path);
        if (base === '') return undefined;
        if (isWindowsPath(base)) {
          const foldedBase = base.toLowerCase();
          const foldedFull = full.toLowerCase();
          if (foldedFull === foldedBase) return '';
          if (foldedFull.startsWith(`${foldedBase}/`)) return full.slice(base.length + 1);
          return undefined;
        }
        if (full === base) return '';
        if (full.startsWith(`${base}/`)) return full.slice(base.length + 1);
        return undefined;
      }
  
      /**
       * Format one path as the editor's `@` reference grammar. Whitespace uses
       * the quoted form; a directory keeps its trailing slash inside closed
       * quotes so a settled folder reference is a complete token.
       * @param relative - workspace-relative path with forward slashes.
       * @param isDirectory - whether the row is a directory.
       * @returns the mention, or undefined when the grammar cannot represent it.
       */
      function formatMention(relative, isDirectory) {
        let path = toPosix(relative);
        path = isDirectory ? `${path.replace(/\/+$/, '')}/` : path.replace(/\/+$/, '');
        if (path === '' || path === '/') return undefined;
        if (/[\u0000-\u001f\u007f-\u009f"]/u.test(path)) return undefined;
        return /\s/u.test(path) ? `@"${path}"` : `@${path}`;
      }
  
      /** The final path segment, with the folder slash the chip label shows. */
      function entryLabel(relative, isDirectory) {
        const trimmed = toPosix(relative).replace(/\/+$/, '');
        const name = trimmed.slice(trimmed.lastIndexOf('/') + 1);
        return isDirectory ? `${name}/` : name;
      }
  
      /**
       * The composer's document end in detect-projection coordinates. A chip
       * occupies one object-replacement character there while the published
       * draft expands it to `clipboardText`, so each chip shortens the span by
       * its length minus one.
       * @param snapshot - published input state.
       * @returns the detect coordinate of the document end.
       */
      function detectEnd(snapshot) {
        let end = typeof snapshot.draft === 'string' ? snapshot.draft.length : 0;
        const occurrences = Array.isArray(snapshot.occurrences) ? snapshot.occurrences : [];
        for (const occurrence of occurrences) {
          if (occurrence === null || typeof occurrence !== 'object') continue;
          const length = typeof occurrence.length === 'number' ? occurrence.length : 0;
          if (length > 1) end -= length - 1;
        }
        return end < 0 ? 0 : end;
      }
  
      /**
       * The workspace root a session belongs to: the Workspace it is accounted
       * to, or the working directory the session controller reports.
       * @param ctx - this plugin's client context.
       * @param sessionId - target session.
       * @returns the absolute root, or undefined when neither source knows it.
       */
      function workspaceRootOf(ctx, sessionId) {
        const workspaces = ctx.get('workspaces');
        if (workspaces !== undefined && workspaces !== null && workspaces.list !== undefined
          && typeof workspaces.list.getSnapshot === 'function') {
          const snapshot = workspaces.list.getSnapshot();
          const items = snapshot !== null && snapshot !== undefined && Array.isArray(snapshot.items)
            ? snapshot.items
            : [];
          for (const item of items) {
            if (item === null || typeof item !== 'object') continue;
            if (!Array.isArray(item.sessionIds) || item.sessionIds.indexOf(sessionId) === -1) continue;
            if (typeof item.path === 'string' && item.path !== '') return item.path;
          }
        }
        const sessions = ctx.get('sessions');
        if (sessions !== undefined && sessions !== null && sessions.list !== undefined
          && typeof sessions.list.getSnapshot === 'function') {
          const snapshot = sessions.list.getSnapshot();
          const record = snapshot !== null && snapshot !== undefined
            && snapshot.byId !== null && snapshot.byId !== undefined
            ? snapshot.byId[sessionId]
            : undefined;
          if (record !== null && record !== undefined && typeof record.cwd === 'string' && record.cwd !== '') {
            return record.cwd;
          }
        }
        return undefined;
      }
  
      /** The session that owns a composer card: the mounted slot entry first. */
      function sessionOfCard(cards, card) {
        const mapped = cards.get(card);
        if (typeof mapped === 'string' && mapped !== '') return mapped;
        const holder = typeof card.closest === 'function' ? card.closest(SESSION_SELECTOR) : null;
        const attribute = holder === null ? null : holder.getAttribute('data-conversation-session');
        return attribute === null || attribute === '' ? undefined : attribute;
      }
  
      /** Return the keyboard to the composer once an insertion settled. */
      function focusComposer(input) {
        try {
          if (typeof input.focus === 'function') input.focus();
        } catch (error) {
          warn('could not focus the composer', error);
        }
      }
  
      /** Insert the mention as ordinary reference text through the scoped input event. */
      function insertPlainMention(actx, input, mention) {
        const snapshot = input.state.getSnapshot();
        if (snapshot === null || snapshot === undefined || typeof snapshot.draft !== 'string') return;
        if (snapshot.phase !== 'plain' && snapshot.phase !== 'claimed') {
          warn(`composer is not editable (${String(snapshot.phase)}); ignored`);
          return;
        }
        const at = detectEnd(snapshot);
        const separator = snapshot.draft !== '' && !/\s$/u.test(snapshot.draft) ? ' ' : '';
        try {
          actx.emit('slash/input-insert-text', {
            text: `${separator}${mention} `,
            span: { draftRev: snapshot.draftRev, start: at, end: at },
          });
        } catch (error) {
          warn('plain-text insertion failed', error);
          return;
        }
        const settled = input.state.getSnapshot();
        if (settled !== null && settled !== undefined && settled.draft === snapshot.draft) {
          warn('the composer refused the plain-text insertion');
        }
        focusComposer(input);
      }
  
      /**
       * Resolve the session behind one dropped card and append the reference to
       * its composer draft. Every unresolved precondition warns and returns.
       * @param ctx - this plugin's client context.
       * @param cards - composer card to session map maintained by the slot entry.
       * @param card - the composer card the drop landed in.
       * @param path - absolute path carried by the row.
       * @param kind - `file`, `directory`, or `other` from the row.
       */
      function insertTreeReference(ctx, cards, card, path, kind) {
        const sessionId = sessionOfCard(cards, card);
        if (sessionId === undefined) {
          warn('the drop target has no session; ignored');
          return;
        }
        const root = workspaceRootOf(ctx, sessionId);
        if (root === undefined) {
          warn(`the workspace root for session "${sessionId}" is unavailable; ignored`);
          return;
        }
        const relative = relativeToRoot(root, path);
        if (relative === undefined) {
          warn(`the path is outside the workspace root "${root}": ${path}`);
          return;
        }
        if (relative === '') {
          warn(`the path is the workspace root itself: ${path}`);
          return;
        }
        const isDirectory = kind === 'directory';
        const mention = formatMention(relative, isDirectory);
        if (mention === undefined) {
          warn(`the path cannot be expressed as an @ reference: ${relative}`);
          return;
        }
        const sessions = ctx.get('sessions');
        const actx = sessions !== undefined && sessions !== null && typeof sessions.scope === 'function'
          ? sessions.scope(sessionId)
          : undefined;
        if (actx === undefined) {
          warn(`the session scope for "${sessionId}" is unavailable; ignored`);
          return;
        }
        const conversation = actx.get('conversation') !== undefined ? actx.get('conversation') : ctx.get('conversation');
        if (conversation === undefined || conversation === null || conversation.input === undefined
          || typeof conversation.input.for !== 'function') {
          warn('the conversation input service is unavailable; ignored');
          return;
        }
        const input = conversation.input.for(actx);
        if (input === undefined || input === null || input.state === undefined
          || typeof input.state.getSnapshot !== 'function') {
          warn('the conversation input facade is unavailable; ignored');
          return;
        }
        const snapshot = input.state.getSnapshot();
        if (snapshot === null || snapshot === undefined || typeof snapshot.draft !== 'string') {
          warn('the composer draft is unavailable; ignored');
          return;
        }
        if (snapshot.phase !== 'plain' && snapshot.phase !== 'claimed') {
          warn(`composer is not editable (${String(snapshot.phase)}); ignored`);
          return;
        }
        const at = detectEnd(snapshot);
        const hasChips = Array.isArray(snapshot.occurrences) && snapshot.occurrences.length > 0;
        const needsSeparator = snapshot.draft !== '' && !/\s$/u.test(snapshot.draft);
        if (!hasChips && !needsSeparator && typeof input.insertReference === 'function') {
          const inserted = input.insertReference({
            source: 'reference',
            ref: mention,
            label: entryLabel(relative, isDirectory),
            appearance: isDirectory ? 'folder' : 'file',
            clipboardText: mention,
          }, { draftRev: snapshot.draftRev, start: at, end: at });
          if (inserted === true) {
            focusComposer(input);
            return;
          }
          warn('the reference insertion was rejected; falling back to plain text');
        }
        insertPlainMention(actx, input, mention);
      }
  
      /**
       * Slot entry mounted in every session composer. It owns no pixels: its
       * only job is recording which card belongs to which session so a drop can
       * address the right draft.
       * @param props - standard session slot props plus this entry's injection.
       */
      function TreeDropTarget({ sessionId, cards }) {
        const targetRef = React.useRef(null);
        React.useEffect(() => {
          const element = targetRef.current;
          if (element === null) return undefined;
          const card = element.closest(CARD_SELECTOR);
          if (card === null) {
            warn('the composer card was not found for the drop target');
            return undefined;
          }
          cards.set(card, sessionId);
          return () => {
            if (cards.get(card) === sessionId) cards.delete(card);
          };
        }, [sessionId, cards]);
        return h('span', { ref: targetRef, hidden: true, 'data-dsh-tree-drag-target': '' });
      }
  
      return {
        inject: ['slots'],
        apply(ctx) {
          const cards = new Map();
  
          // One effect owns every global resource: the stylesheet, the observer
          // that marks lazily inserted rows, and the capture-phase drag bridge.
          ctx.effect(() => {
            const style = document.createElement('style');
            style.setAttribute(STYLE_ATTRIBUTE, '');
            style.textContent = [
              `${ROW_SELECTOR}[draggable="true"]{cursor:grab}`,
            ].join('\n');
            document.head.appendChild(style);
  
            for (const row of document.querySelectorAll(ROW_SELECTOR)) markRow(row);
            const observer = new MutationObserver((records) => {
              for (const record of records) {
                for (const node of record.addedNodes) markSubtree(node);
              }
            });
            observer.observe(document.documentElement, { childList: true, subtree: true });
  
            const onDragStart = (event) => {
              const row = elementInPath(event, ROW_SELECTOR);
              if (row === null) return;
              const path = row.getAttribute('data-files-path');
              const kind = row.getAttribute('data-files-entry');
              if (path === null || path === '' || (kind !== 'file' && kind !== 'directory' && kind !== 'other')) return;
              const transfer = event.dataTransfer;
              if (transfer === null) return;
              try {
                transfer.setData(MIME, JSON.stringify({ path, kind }));
                transfer.setData('text/plain', path);
                transfer.effectAllowed = 'copy';
              } catch (error) {
                warn('could not set the drag payload', error);
              }
            };
  
            const onDragOver = (event) => {
              if (!hasPathMime(event.dataTransfer)) return;
              if (elementInPath(event, CARD_SELECTOR) === null) return;
              event.preventDefault();
              event.stopImmediatePropagation();
              try {
                event.dataTransfer.dropEffect = 'copy';
              } catch (error) {
                warn('could not set the drop effect', error);
              }
            };
  
            const onDrop = (event) => {
              const transfer = event.dataTransfer;
              if (!hasPathMime(transfer)) return;
              const card = elementInPath(event, CARD_SELECTOR);
              if (card === null) return;
              event.preventDefault();
              event.stopImmediatePropagation();
              let payload;
              try {
                payload = JSON.parse(transfer.getData(MIME));
              } catch (error) {
                warn('the drag payload was not valid JSON', error);
                return;
              }
              if (payload === null || typeof payload !== 'object'
                || typeof payload.path !== 'string' || payload.path === ''
                || (payload.kind !== 'file' && payload.kind !== 'directory' && payload.kind !== 'other')) {
                warn('the drag payload was malformed', payload);
                return;
              }
              try {
                insertTreeReference(ctx, cards, card, payload.path, payload.kind);
              } catch (error) {
                warn('the drop could not be inserted', error);
              }
            };
  
            window.addEventListener('dragstart', onDragStart, true);
            window.addEventListener('dragover', onDragOver, true);
            window.addEventListener('drop', onDrop, true);
  
            return () => {
              observer.disconnect();
              window.removeEventListener('dragstart', onDragStart, true);
              window.removeEventListener('dragover', onDragOver, true);
              window.removeEventListener('drop', onDrop, true);
              style.remove();
              for (const row of document.querySelectorAll(`${ROW_SELECTOR}[draggable="true"]`)) {
                row.removeAttribute('draggable');
              }
            };
          }, 'dsh-tree-drag: sidebar rows and composer drops');
  
          ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
            name: 'conversation.input.left',
            id: 'tree-drag-target',
            order: 20,
            inject: () => ({ cards }),
          }, TreeDropTarget));
        },
      };
    })()
    return {
      inject: ['slots', 'locale', 'documentPreviews'],
      apply(ctx) {
        if (ctx.locale !== undefined && ctx.locale !== null && typeof ctx.locale.register === 'function') {
          try {
            ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'md-edit: dictionaries')
          } catch (error) {
            console.error('[md-edit] locale registration failed', error)
          }
          try {
            if (typeof ctx.locale.getLocale === 'function') {
              const snapshot = ctx.locale.getLocale()
              if (snapshot !== undefined && snapshot !== null && typeof snapshot.active === 'string') activeLocale = snapshot.active
            }
          } catch {
            // Keep the default locale.
          }
        }
        ctx.effect(() => ctx.documentPreviews.register({
          id: BODY_ID,
          extensions: ['md', 'markdown'],
          priority: 'extension',
          title: () => translate('viewer.label'),
          loading: 'renderer',
          wrap: false,
        }), 'md-edit: Markdown implementation')
        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({
          name: 'sidebar.right.tab.document',
          key: BODY_ID,
          locale: NS,
        }, MarkdownBody)), 'md-edit: document body')
        treeDrag.apply(ctx)
      },
      /** Internal: pure helpers exercised by this package's own check. */
      __renderMarkdown: renderMarkdown,
      __renderDocument: renderDocument,
      __resolveLocal: resolveLocal,
      __neutralizeLinks: neutralizeLinks,
      __serializeBlock: serializeBlock,
      __serializeInline: serializeInline,
      __serializeRawNode: serializeRawNode,
      __buildSource: buildSource,
      __treeDrag: treeDrag,
    }
  },
})

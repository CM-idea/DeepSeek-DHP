/**
 * Self-check for the browser half's pure functions: the Markdown renderer and
 * the relative-destination resolver. DOM stages (sanitize/rewrite) need a
 * browser and are not covered here.
 */
import { strict as assert } from 'node:assert'

let captured = null
globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
await import(new URL('../client.js', import.meta.url).href)
assert.ok(captured !== null, 'client.js must register a module')

const module = captured.factory(() => ({ createElement() {} }))
const render = module.__renderMarkdown
const resolveLocal = module.__resolveLocal

const source = `---
title: SnowAir
---

<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/banner-dark.png" />
  <img src="./images/banner.png" alt="SnowAir" width="600" />
</picture></p>

<h1 align="center">SnowAir 轻雪</h1>

## 功能

| 名称 | 图标 |
| --- | --- |
| 区域截图 | ![区域截图](./images/icon/region.svg) |
| 贴图 | <img src="images/icon/pin.svg" height="20" /> |

\`\`\`js
const a = "<b>not html</b>"
\`\`\`

正文 **加粗** 与 [链接](./docs/a.md)。
`

const html = render(source)
const checks = {
  'frontmatter box': html.includes('<details class="md-frontmatter">'),
  'inline html block kept': html.includes('<p align="center"><picture>'),
  'raw img src kept for the DOM stage': html.includes('src="./images/banner.png"'),
  'heading rendered': html.includes('<h2>功能</h2>'),
  'table rendered': html.includes('<th>名称</th>') && html.includes('<td>区域截图</td>'),
  'markdown image rendered': html.includes('src="./images/icon/region.svg"'),
  'html image inside a cell survives': html.includes('<img src="images/icon/pin.svg" height="20"'),
  'code fence escaped': html.includes('&lt;b&gt;not html&lt;/b&gt;'),
  'emphasis rendered': html.includes('<strong>加粗</strong>'),
  'link rendered': html.includes('<a href="./docs/a.md">链接</a>'),
}
for (const [name, passed] of Object.entries(checks)) {
  assert.ok(passed, 'failed: ' + name)
}
assert.ok(!html.includes('<details class="md-frontmatter">\n<p>'), 'frontmatter must not leak into the body')

// Authored character references stay references; the browser turns them into their glyphs.
const entities = render('| 版&nbsp;本 | 说明 |\n| --- | --- |\n| Lite | 点&nbsp;此&nbsp;获取 |')
assert.ok(entities.includes('版&nbsp;本'), 'entity inside a table cell must survive')
assert.ok(!entities.includes('&amp;nbsp;'), 'entities must not be double-escaped')

// Spacer paragraphs from GitHub READMEs must not add height.
const spacer = render('正文\n\n&nbsp;\n\n尾部')
assert.ok(!spacer.includes('<p>&nbsp;</p>'), 'a spacer paragraph is dropped')
assert.ok(spacer.includes('<p>正文</p>') && spacer.includes('<p>尾部</p>'), 'real paragraphs remain')

// Reference-style links resolve from definitions, and the definitions are not body text.
const reference = render('| 获取方式 |\n| --- |\n| [点此获取][releases-link] |\n\n[releases-link]: https://example.com/r\n')
assert.ok(reference.includes('<a href="https://example.com/r">点此获取</a>'), 'a reference link resolves')
assert.ok(!reference.includes('[releases-link]'), 'the bracket form must not survive')
assert.ok(!reference.includes('releases-link]:'), 'the definition line must not survive')
const collapsed = render('见 [文档][]。\n\n[文档]: https://example.com/d\n')
assert.ok(collapsed.includes('<a href="https://example.com/d">文档</a>'), 'the collapsed reference resolves')

// A link label that is itself inline code must keep its text.
const codeLink = render('全文见 [`LICENSE`](LICENSE)。')
assert.ok(codeLink.includes('<a href="LICENSE"><code>LICENSE</code></a>'), 'a code label inside a link survives')

const root = 'F:/Chengmei/SnowAir/'
assert.equal(resolveLocal('./images/banner.png', root), 'F:/Chengmei/SnowAir/images/banner.png')
assert.equal(resolveLocal('images/icon/region.svg', root), 'F:/Chengmei/SnowAir/images/icon/region.svg')
assert.equal(resolveLocal('../figures/a.png', root), 'F:/Chengmei/figures/a.png')
assert.equal(resolveLocal('C:\\pics\\a.png', root), 'F:/pics/a.png'.replace('F:', 'C:'))
assert.equal(resolveLocal('https://example.com/a.png', root), null)
assert.equal(resolveLocal('data:image/png;base64,AAAA', root), null)
assert.equal(resolveLocal('#anchor', root), null)
assert.equal(resolveLocal('', root), null)

// Authored links render, but never activate: `href`, `target`, and `rel` are removed.
const attributes = { href: '#-版本', target: '_blank', rel: 'noreferrer', class: 'x' }
const anchor = {
  attributes,
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null },
  removeAttribute(name) { delete attributes[name] },
  setAttribute(name, value) { attributes[name] = value },
}
module.__neutralizeLinks({ querySelectorAll: () => [anchor] })
assert.equal(attributes.href, undefined, 'href must be removed')
assert.equal(attributes.target, undefined, 'target must be removed')
assert.equal(attributes.rel, undefined, 'rel must be removed')
assert.equal(attributes.tabindex, '-1', 'the link must leave the tab order')
assert.equal(attributes['data-md-link'], '', 'the link keeps a marker for styling')
assert.equal(attributes.class, 'x', 'unrelated attributes survive')

console.log('renderer + resolver: all checks passed')
console.log('--- rendered sample ---')
console.log(html)

/**
 * Self-check for the block model and the source serializers. The nodes are plain
 * stubs with the DOM surface the serializers use, so this runs without a browser.
 */
import { strict as assert } from 'node:assert'

let captured = null
globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
await import(new URL('../client.js', import.meta.url).href)
const module = captured.factory(() => ({ createElement() {} }))
const renderDocument = module.__renderDocument
const serializeBlock = module.__serializeBlock
const serializeInline = module.__serializeInline
const serializeRawNode = module.__serializeRawNode
const buildSource = module.__buildSource

/** One stub text node. */
function textNode(value) {
  return { nodeType: 3, nodeName: '#text', nodeValue: value, childNodes: [] }
}

/** One stub element with the attributes the serializers read. */
function element(name, attributes = {}, children = []) {
  return {
    nodeType: 1,
    nodeName: name.toUpperCase(),
    attributes,
    childNodes: children,
    getAttribute(attributeName) {
      return Object.prototype.hasOwnProperty.call(attributes, attributeName) ? attributes[attributeName] : null
    },
  }
}

// --- block model -----------------------------------------------------------

const source = '第一段\n\n## 标题\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n<p align="center"><img src="./images/a.png" /></p>\n'
const model = renderDocument(source)
assert.equal(model.blocks.length, 4, 'one block per top-level construct')
assert.deepEqual(model.blocks.map(block => block.kind), ['md', 'md', 'md', 'html'])
assert.equal(model.lines.slice(model.blocks[0].start, model.blocks[0].end).join('\n'), '第一段')
assert.equal(model.lines.slice(model.blocks[3].start, model.blocks[3].end).join('\n'), '<p align="center"><img src="./images/a.png" /></p>')

// --- inline serialization --------------------------------------------------

assert.equal(
  serializeInline(element('strong', {}, [textNode('加粗')])),
  '**加粗**',
)
assert.equal(
  serializeInline(element('a', { 'data-md-href': 'https://example.com/x' }, [textNode('链接')])),
  '[链接](https://example.com/x)',
)
assert.equal(
  serializeInline(element('img', { src: 'api/file?path=x', 'data-md-src': './images/a.png', alt: '图' })),
  '![图](./images/a.png)',
)
assert.equal(
  serializeInline(element('code', {}, [textNode('npm i')])),
  '`npm i`',
)
assert.equal(serializeInline(element('br')), '  \n')

// --- block serialization ---------------------------------------------------

const paragraph = element('p', {}, [textNode('新'), element('strong', {}, [textNode('文字')])])
assert.equal(serializeBlock(element('section', {}, [paragraph]), { kind: 'md' }), '新**文字**')

const heading = element('h2', {}, [textNode('标题')])
assert.equal(serializeBlock(element('section', {}, [heading]), { kind: 'md' }), '## 标题')

const list = element('ul', {}, [
  element('li', {}, [textNode('一')]),
  element('li', {}, [textNode('二')]),
])
assert.equal(serializeBlock(element('section', {}, [list]), { kind: 'md' }), '- 一\n- 二')

const table = element('table', {}, [
  element('thead', {}, [element('tr', {}, [element('th', {}, [textNode('a')]), element('th', {}, [textNode('b')])])]),
  element('tbody', {}, [element('tr', {}, [element('td', {}, [textNode('1')]), element('td', {}, [textNode('2')])])]),
])
assert.equal(serializeBlock(element('section', {}, [table]), { kind: 'md' }), '| a | b |\n| --- | --- |\n| 1 | 2 |')

// An HTML block keeps its authored markup, including the original image destination.
const htmlBlock = element('p', { align: 'center' }, [
  element('picture', {}, [
    element('source', { media: '(prefers-color-scheme: light)', srcset: 'api/file?path=y', 'data-md-srcset': './images/b.png' }),
    element('img', { src: 'api/file?path=x', 'data-md-src': './images/a.png', alt: 'SnowAir' }),
  ]),
])
assert.equal(
  serializeBlock(element('section', {}, [htmlBlock]), { kind: 'html' }),
  '<p align="center"><picture><source media="(prefers-color-scheme: light)" srcset="./images/b.png"><img src="./images/a.png" alt="SnowAir"></picture></p>',
)

// A paragraph that contains authored HTML keeps that HTML inline.
assert.equal(
  serializeBlock(element('section', {}, [element('p', {}, [textNode('见 '), element('img', { src: 'x', 'data-md-src': './i.png', alt: '' })])]), { kind: 'md' }),
  '见 ![](./i.png)',
)

// --- buildSource: untouched blocks keep their exact source ------------------

const model2 = renderDocument('第一段\n\n第二段\n\n第三段\n')
const sections = [
  { section: element('section', { 'data-i': '0' }, [element('p', {}, [textNode('第一段')])]), base: '<p>第一段</p>' },
  { section: element('section', { 'data-i': '1' }, [element('p', {}, [textNode('第二段（改）')])]), base: '<p>第二段</p>' },
  { section: element('section', { 'data-i': '2' }, [element('p', {}, [textNode('第三段')])]), base: '<p>第三段</p>' },
]
for (let index = 0; index < model2.blocks.length; index += 1) {
  model2.blocks[index].baseHtml = sections[index].base
  sections[index].section.innerHTML = index === 1 ? '<p>第二段（改）</p>' : sections[index].base
}
const container = {
  querySelectorAll: () => sections.map(entry => entry.section),
}
const rebuilt = buildSource(container, model2)
assert.equal(rebuilt, '第一段\n\n第二段（改）\n\n第三段\n', 'only the edited block is rewritten')

console.log('block model + serializers: all checks passed')

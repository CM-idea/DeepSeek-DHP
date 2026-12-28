/** Render the real README through the plugin renderer and show the first blocks. */
import { readFileSync } from 'node:fs'

let captured = null
globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
await import(new URL('../client.js', import.meta.url).href)
const module = captured.factory(() => ({ createElement() {} }))

const source = readFileSync('F:/Chengme/SnowAir/README.md', 'utf8')
const html = module.__renderMarkdown(source)
console.log('=== first 2400 chars ===')
console.log(html.slice(0, 2400))
console.log('\n=== stats ===')
console.log('p tags:', (html.match(/<p[ >]/g) || []).length)
console.log('h3 tags:', (html.match(/<h3[ >]/g) || []).length)
console.log('table tags:', (html.match(/<table/g) || []).length)
console.log('img tags:', (html.match(/<img/g) || []).length)
console.log('anchors:', (html.match(/<a /g) || []).length)
console.log('literal reference label left:', html.includes('releases-link'))
console.log('definition line left:', /releases-link\]:/.test(html))

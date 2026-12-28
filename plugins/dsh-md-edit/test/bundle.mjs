/**
 * Self-check for the merged bundle: one client module must still expose the
 * Markdown editor API and include the former dsh-tree-drag feature.
 */
import { strict as assert } from 'node:assert'

let captured = null
globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
await import(new URL('../client.js', import.meta.url).href)
assert.ok(captured !== null, 'client.js must register a module')
assert.equal(captured.id, '@local/dsh-md-edit')

const plugin = captured.factory(name => {
  assert.equal(name, 'react')
  return { createElement() {}, Fragment: 'Fragment' }
})
assert.deepEqual(plugin.inject, ['slots', 'locale', 'documentPreviews'])
assert.equal(typeof plugin.apply, 'function')
assert.equal(typeof plugin.__renderMarkdown, 'function')
assert.ok(plugin.__treeDrag, 'merged file-tree drag feature must be present')
assert.deepEqual(plugin.__treeDrag.inject, ['slots'])
assert.equal(typeof plugin.__treeDrag.apply, 'function')

console.log('merged bundle: Markdown editor + tree drag present')

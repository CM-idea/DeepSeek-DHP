/**
 * Client half of the turn-stats bundle.
 *
 * One compact chip joins the finalized assistant message's action row
 * (`conversation.chat.assistant-actions`). It reports the turn's changed-file
 * count and its added/removed line totals, and opens a portaled popover that
 * lists every changed file with its own `+N −M`.
 *
 * The numbers are derived purely on the Client from the turn's own tool
 * results: `write` / `edit` / `apply_patch` results carry
 * `meta.diffs = [{ path, oldText, newText }]`, where each entry is one applied
 * hunk (3 context lines, `oldText: null` for a pure insertion). Line-diffing
 * `oldText` against `newText` per hunk and summing per path reproduces the
 * reported line counts. Nothing is fetched from the Host, so a restarted Host
 * or a reloaded Session still shows the same numbers; a turn without recorded
 * file changes renders no chip at all.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-turn-stats',
  factory: (require) => {
    const React = require('react')
    const reactDom = require('react-dom')
    const h = React.createElement

    /** Locale namespace owned by this plugin. */
    const NS = 'turn-stats'
    /** The list slot this entry occupies. */
    const SLOT = 'conversation.chat.assistant-actions'
    /** Chat node kind owning one root Tool call (see client-ui-tool registration). */
    const TOOL_NODE_KIND = 'tool-call'
    /** Stable empty value for the tool-node reader. */
    const EMPTY = []
    /** Above this many cells the hunk falls back to a whole-block replacement. */
    const LCS_MAX_CELLS = 1000000

    /**
     * Component-local rules. Token references follow the shipped diff stat
     * (`ui-tool` `ToolRow.module.css`): success/error for the counts, tertiary
     * for the muted label, `--dsw-alias-bg-layer-1` plus the panel elevation for
     * the popover surface, so both themes keep working.
     */
    const CSS = `
.turnStats-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: calc(24px + var(--dsh-content-font-delta, 0px));
  margin: 0;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
@media (hover: hover) {
  .turnStats-chip:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
}
.turnStats-chip[aria-expanded='true'] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
.turnStats-chip:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.turnStats-label { font-size: 12px; line-height: 16px; }
.turnStats-add, .turnStats-del { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.turnStats-add { color: var(--dsw-alias-state-success-primary); }
.turnStats-del { color: var(--dsw-alias-state-error-primary); }
.turnStats-popover {
  position: fixed;
  z-index: 120;
  box-sizing: border-box;
  min-width: 220px;
  max-width: min(420px, calc(100vw - 16px));
  max-height: 280px;
  overflow: auto;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: var(--dsw-elevation-panel);
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-family, inherit);
  font-size: 12px;
}
.turnStats-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.turnStats-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  width: 100%;
  min-height: 24px;
  margin: 0;
  padding: 4px 6px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
}
.turnStats-row[data-interactive] { cursor: pointer; }
@media (hover: hover) {
  .turnStats-row[data-interactive]:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
}
.turnStats-row:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
}
.turnStats-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.turnStats-counts { display: inline-flex; flex: none; gap: 6px; font-size: 11px; line-height: 16px; }
`

    const zh = {
      'chip.files': '{count} 个文件',
      'chip.file': '{count} 个文件',
      'chip.added': '+{count}',
      'chip.deleted': '−{count}',
      'chip.aria': '查看本轮改动的 {count} 个文件',
      'chip.ariaFile': '查看本轮改动的文件',
      'popover.label': '本轮改动的文件',
      'row.aria': '在右侧边栏打开 {path}',
    }

    const en = {
      'chip.files': '{count} files',
      'chip.file': '{count} file',
      'chip.added': '+{count}',
      'chip.deleted': '−{count}',
      'chip.aria': 'Show the {count} files changed in this turn',
      'chip.ariaFile': 'Show the file changed in this turn',
      'popover.label': 'Files changed in this turn',
      'row.aria': 'Open {path} in the right sidebar',
    }

    /** @param {string} text @returns {string[]} */
    function splitLines(text) {
      if (text === '') return []
      const lines = text.split(/\r\n|\n|\r/)
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      return lines
    }

    /**
     * Longest common subsequence length over two line arrays.
     * @param {readonly string[]} left @param {readonly string[]} right
     * @returns {number}
     */
    function commonLineCount(left, right) {
      const width = right.length + 1
      let previous = new Uint32Array(width)
      let current = new Uint32Array(width)
      for (let i = left.length - 1; i >= 0; i--) {
        for (let j = right.length - 1; j >= 0; j--) {
          current[j] = left[i] === right[j] ? previous[j + 1] + 1 : Math.max(previous[j], current[j + 1])
        }
        const swap = previous
        previous = current
        current = swap
      }
      return previous[0]
    }

    /**
     * Added and deleted line totals between two texts.
     * @param {readonly string[]} before @param {readonly string[]} after
     * @returns {{ added: number, deleted: number }}
     */
    function lineTotals(before, after) {
      if (before.length === 0) return { added: after.length, deleted: 0 }
      if (after.length === 0) return { added: 0, deleted: before.length }
      let start = 0
      const minimum = Math.min(before.length, after.length)
      while (start < minimum && before[start] === after[start]) start++
      let endBefore = before.length - 1
      let endAfter = after.length - 1
      while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
        endBefore--
        endAfter--
      }
      const middleBefore = before.slice(start, endBefore + 1)
      const middleAfter = after.slice(start, endAfter + 1)
      if (middleBefore.length === 0) return { added: middleAfter.length, deleted: 0 }
      if (middleAfter.length === 0) return { added: 0, deleted: middleBefore.length }
      const common = middleBefore.length * middleAfter.length <= LCS_MAX_CELLS
        ? commonLineCount(middleBefore, middleAfter)
        : 0
      return { added: middleAfter.length - common, deleted: middleBefore.length - common }
    }

    /**
     * Narrow one opaque `meta.diffs` hunk to its path and line totals.
     * @param {unknown} hunk @returns {{ path: string, added: number, deleted: number } | null}
     */
    function hunkTotals(hunk) {
      if (hunk === null || typeof hunk !== 'object') return null
      const { path, oldText, newText } = hunk
      if (typeof path !== 'string' || path === '') return null
      if (oldText !== null && typeof oldText !== 'string') return null
      if (typeof newText !== 'string') return null
      const totals = lineTotals(splitLines(oldText === null ? '' : oldText), splitLines(newText))
      return { path, added: totals.added, deleted: totals.deleted }
    }

    /**
     * Collect the file diffs a settled Tool call recorded, including its child
     * calls, skipping failed calls whose change never landed.
     * @param {unknown} block @param {Array<{path: string, added: number, deleted: number}>} out
     * @returns {void}
     */
    function collectDiffs(block, out) {
      if (block === null || typeof block !== 'object') return
      if (block.kind === 'tool-result' && block.isError !== true) {
        const meta = block.meta
        if (meta !== null && typeof meta === 'object' && Array.isArray(meta.diffs)) {
          for (const hunk of meta.diffs) {
            const totals = hunkTotals(hunk)
            if (totals !== null) out.push(totals)
          }
        }
      }
      if (Array.isArray(block.subCalls)) {
        for (const subCall of block.subCalls) collectDiffs(subCall, out)
      }
    }

    /**
     * Per-path aggregates for one turn's Tool rows.
     * @param {readonly unknown[]} toolData
     * @param {{ blocks: WeakMap<object, readonly object[] | null> }} cache
     * @returns {{ files: ReadonlyArray<{path: string, added: number, deleted: number}>, added: number, deleted: number } | null}
     */
    function buildStats(toolData, cache) {
      if (!Array.isArray(toolData) || toolData.length === 0) return null
      const byPath = new Map()
      let added = 0
      let deleted = 0
      for (const data of toolData) {
        if (data === null || typeof data !== 'object') continue
        const root = data.root
        if (root === null || typeof root !== 'object') continue
        let entries = cache.blocks.get(root)
        if (entries === undefined) {
          const collected = []
          collectDiffs(root, collected)
          entries = collected.length === 0 ? null : collected
          cache.blocks.set(root, entries)
        }
        if (entries === null) continue
        for (const entry of entries) {
          // A hunk that only moved a trailing newline reports no line change;
          // a chip must never read `+0 −0`.
          if (entry.added === 0 && entry.deleted === 0) continue
          const previous = byPath.get(entry.path)
          if (previous === undefined) {
            byPath.set(entry.path, { path: entry.path, added: entry.added, deleted: entry.deleted })
          } else {
            previous.added += entry.added
            previous.deleted += entry.deleted
          }
          added += entry.added
          deleted += entry.deleted
        }
      }
      if (byPath.size === 0) return null
      const files = [...byPath.values()].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
      return { files, added, deleted }
    }

    /** @param {unknown} location @returns {number} */
    function turnOfLocation(location) {
      if (location === null || typeof location !== 'object') return -1
      const turn = location.turn
      if (turn === null || typeof turn !== 'object') return -1
      return typeof turn.turn === 'number' ? turn.turn : -1
    }

    /**
     * Resolve the turn a finalized assistant message belongs to. The row's
     * owner prop is the durable message id of the turn's closing Assistant.
     * @param {any} snapshot @param {unknown} messageId @returns {number} the turn, or -1
     */
    function turnOfMessage(snapshot, messageId) {
      if (snapshot === null || typeof snapshot !== 'object') return -1
      if (messageId === null || messageId === undefined) return -1
      const store = snapshot.nodes
      if (store === null || typeof store !== 'object' || typeof store.values !== 'function') return -1
      let nodes
      try {
        nodes = store.values()
      } catch (error) {
        return -1
      }
      if (!Array.isArray(nodes)) return -1
      let fallback = -1
      for (const node of nodes) {
        if (node === null || typeof node !== 'object') continue
        const data = node.data
        if (data === null || typeof data !== 'object') continue
        const finalNode = data.finalNode
        if (finalNode !== null && typeof finalNode === 'object' && finalNode.messageId === messageId) {
          return typeof data.turn === 'number' ? data.turn : turnOfLocation(node.location)
        }
        const closing = data.closing
        if (closing !== null && typeof closing === 'object') {
          const closingFinal = closing.finalNode
          if (closingFinal !== null && typeof closingFinal === 'object' && closingFinal.messageId === messageId) {
            if (typeof data.turn === 'number') return data.turn
            const viaLocation = turnOfLocation(node.location)
            if (viaLocation >= 0) fallback = viaLocation
          }
        }
      }
      return fallback
    }

    /** Mirrors the shipped `dsh-resource://file/session/…` address builder. */
    function encodeSegment(segment) {
      return encodeURIComponent(segment).replace(/%3A/gi, ':')
    }

    /**
     * The right-Sidebar address of one file in a Session.
     * @param {string} sessionId @param {string} path @returns {string}
     */
    function fileAddress(sessionId, path) {
      const normalized = String(path).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
      return 'dsh-resource://file/session/' + encodeSegment(String(sessionId)) + '/' + normalized.split('/').map(encodeSegment).join('/')
    }

    /** Shortened display form of a recorded path; the full value stays in `title`. */
    function displayPath(path) {
      const normalized = String(path).replace(/\\/g, '/')
      const parts = normalized.split('/').filter(part => part !== '')
      if (parts.length <= 3) return normalized
      return '…/' + parts.slice(-3).join('/')
    }

    /** Counts shared by the chip and the popover rows. */
    function counts(t, added, deleted) {
      return [
        h('span', { key: 'added', className: 'turnStats-add' }, t('chip.added', { count: String(added) })),
        h('span', { key: 'deleted', className: 'turnStats-del' }, t('chip.deleted', { count: String(deleted) })),
      ]
    }

    /**
     * The portaled file list. Owns its own listeners: it closes on an outside
     * pointer press and on Escape, repositions itself while the transcript
     * scrolls, and removes every listener on unmount.
     */
    function TurnStatsPopover(props) {
      const { t, files, sidebar, sessionId, anchorRef, onClose } = props
      const popoverRef = React.useRef(null)
      const [position, setPosition] = React.useState(null)

      React.useLayoutEffect(() => {
        let frame = 0
        const place = () => {
          frame = 0
          const anchor = anchorRef.current
          if (anchor === null) return
          const rect = anchor.getBoundingClientRect()
          const element = popoverRef.current
          const width = element === null ? 240 : element.offsetWidth
          const height = element === null ? 0 : element.offsetHeight
          const viewportWidth = window.innerWidth || 0
          const viewportHeight = window.innerHeight || 0
          const margin = 8
          let left = rect.left
          if (left + width > viewportWidth - margin) left = viewportWidth - margin - width
          if (left < margin) left = margin
          let top = rect.bottom + 6
          if (top + height > viewportHeight - margin) {
            const above = rect.top - 6 - height
            top = above >= margin ? above : Math.max(margin, viewportHeight - margin - height)
          }
          setPosition(previous => previous !== null && previous.left === left && previous.top === top
            ? previous
            : { left, top })
        }
        const schedule = () => {
          if (frame !== 0) return
          frame = window.requestAnimationFrame(place)
        }
        place()
        window.addEventListener('resize', schedule)
        window.addEventListener('scroll', schedule, true)
        return () => {
          if (frame !== 0) window.cancelAnimationFrame(frame)
          window.removeEventListener('resize', schedule)
          window.removeEventListener('scroll', schedule, true)
        }
      }, [anchorRef, files])

      React.useEffect(() => {
        const onPointerDown = (event) => {
          const target = event.target
          if (target !== null && typeof target === 'object' && typeof target.nodeType === 'number') {
            const popover = popoverRef.current
            const anchor = anchorRef.current
            if (popover !== null && popover.contains(target)) return
            if (anchor !== null && anchor.contains(target)) return
          }
          onClose()
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') onClose()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [anchorRef, onClose])

      const openable = typeof sessionId === 'string' && sessionId !== ''
        && sidebar !== null && typeof sidebar === 'object'
        && typeof sidebar.available === 'function' && sidebar.available() === true
      const rows = files.map((file) => {
        const content = [
          h('span', { key: 'path', className: 'turnStats-path', title: file.path }, displayPath(file.path)),
          h('span', { key: 'counts', className: 'turnStats-counts' }, counts(t, file.added, file.deleted)),
        ]
        if (!openable) {
          return h('li', { key: file.path }, h('div', { className: 'turnStats-row', title: file.path }, content))
        }
        return h('li', { key: file.path }, h('button', {
          type: 'button',
          className: 'turnStats-row',
          title: file.path,
          'data-interactive': '',
          'aria-label': t('row.aria', { path: file.path }),
          onClick: () => {
            sidebar.open(fileAddress(sessionId, file.path))
            onClose()
          },
        }, content))
      })

      const style = position === null
        ? { visibility: 'hidden', top: '0px', left: '0px' }
        : { top: position.top + 'px', left: position.left + 'px' }
      return h('div', {
        ref: popoverRef,
        className: 'turnStats-popover',
        role: 'dialog',
        'aria-label': t('popover.label'),
        'data-turn-stats-popover': '',
        style,
      }, h('ul', { className: 'turnStats-list' }, rows))
    }

    /**
     * The action-row entry: the chip, its popover, and the turn's aggregates.
     * @param {any} props owner `{ messageId }`, the standard slot kit, and this
     * entry's injected faces.
     */
    function TurnStatsAction(props) {
      const { messageId, t, useChat } = props
      const turn = useChat((snapshot) => {
        try {
          return turnOfMessage(snapshot, messageId)
        } catch (error) {
          return -1
        }
      })
      const toolData = useChat((snapshot) => {
        if (turn < 0) return EMPTY
        try {
          const store = snapshot.nodes
          if (store === null || typeof store !== 'object' || typeof store.turnDataSource !== 'function') return EMPTY
          const source = store.turnDataSource(turn, TOOL_NODE_KIND)
          if (source === null || typeof source !== 'object' || typeof source.getSnapshot !== 'function') return EMPTY
          return source.getSnapshot()
        } catch (error) {
          return EMPTY
        }
      })
      const stats = React.useMemo(() => {
        if (turn < 0) return null
        try {
          return props.computeStats(toolData)
        } catch (error) {
          return null
        }
      }, [turn, toolData])
      const [open, setOpen] = React.useState(false)
      const chipRef = React.useRef(null)
      const close = React.useCallback(() => { setOpen(false) }, [])

      if (stats === null) return null

      const label = stats.files.length === 1
        ? t('chip.file', { count: '1' })
        : t('chip.files', { count: String(stats.files.length) })
      const chip = h('button', {
        ref: chipRef,
        key: 'chip',
        type: 'button',
        className: 'turnStats-chip',
        'data-turn-stats-chip': '',
        // The action row is a flex container that renders shipped controls
        // after the slot's entries (branch, usage, clock). Sibling order is
        // fixed, so this flex `order` value is what puts the chip last.
        style: { order: 100 },
        'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false',
        'aria-label': stats.files.length === 1
          ? t('chip.ariaFile')
          : t('chip.aria', { count: String(stats.files.length) }),
        onClick: (event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(value => !value)
        },
      },
      h('span', { key: 'label', className: 'turnStats-label' }, label),
      counts(t, stats.added, stats.deleted))

      return h(React.Fragment, null,
        h('style', { key: 'style' }, CSS),
        chip,
        open
          ? reactDom.createPortal(h(TurnStatsPopover, {
            key: 'popover',
            t,
            files: stats.files,
            sidebar: props.sidebar,
            sessionId: props.sessionId,
            anchorRef: chipRef,
            onClose: close,
          }), document.body)
          : null)
    }

    return {
      inject: ['slots', 'locale'],
      /**
       * Register the chip and its dictionary. Every registration is an effect
       * owned by this context, so unloading the plugin removes the entry, the
       * copy, and the component with its listeners.
       * @param {any} ctx client root context
       */
      apply(ctx) {
        const cache = { blocks: new WeakMap() }
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-turn-stats: dictionaries')

        /**
         * Optional right-Sidebar face. Resolved lazily so the chip still works in
         * a composition without `sidebarRight`; the rows then stay inert.
         */
        const sidebar = {
          available() {
            const service = ctx.get('sidebarRight')
            return service !== null && typeof service === 'object' && typeof service.openResource === 'function'
          },
          open(address) {
            const service = ctx.get('sidebarRight')
            if (service !== null && typeof service === 'object' && typeof service.openResource === 'function') {
              service.openResource(address)
            }
          },
        }

        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          id: '@local/dsh-turn-stats',
          order: 100,
          locale: NS,
          inject: () => ({
            computeStats: (toolData) => buildStats(toolData, cache),
            sidebar,
          }),
        }, TurnStatsAction))
      },
    }
  },
})

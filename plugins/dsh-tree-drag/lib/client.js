/**
 * Client half of the dsh-tree-drag bundle.
 *
 * Makes the rows of the right-sidebar file tree draggable and, when one is
 * dropped on a chat composer card, appends a workspace-relative `@` reference
 * to that session's composer draft. Editing goes through the public
 * Conversation input face: a reference chip when the draft has no chips,
 * plain reference text otherwise.
 *
 * The factory only builds the plugin object; listeners, the MutationObserver,
 * and the stylesheet are installed inside `apply` and removed with it.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-tree-drag',
  factory(require) {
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
  },
});

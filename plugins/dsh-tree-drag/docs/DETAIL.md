# Tree drag references

Drag a file or folder row from the right sidebar file tree into the message composer. On drop the plugin appends a native `@` reference for that entry's workspace-relative path to the composer draft.

## Behavior

- Every file, folder, and other-entry row in the right sidebar file tree becomes draggable, including rows that appear later when a directory expands.
- Dragging publishes `application/x-dsh-tree-path` with the row's absolute path and entry kind, plus the path as `text/plain`.
- A drop is accepted only on a chat composer card and only for that custom type. Other drags and other drop targets are untouched.
- Dropped paths are translated to the session's workspace root with forward slashes, so `@src/components/`, `@src/main.ts`, and `@"my dir/"` are the forms the draft receives.
- Folders keep one trailing slash. Paths containing whitespace use the quoted `@"…"` form. The plugin never inserts an absolute path.
- When the draft has no existing reference chips, the reference is inserted as a composer reference chip. A draft that already carries chips, or whose last character is not whitespace, receives the same text as a plain reference so the draft position stays unambiguous.
- Rows are marked `draggable="true"` and get a grab cursor. The stylesheet, the MutationObserver, and the window drag listeners are all removed when the plugin is disabled.

## Limitations

- The drop target must expose a known workspace root. A path outside that root, or a session whose workspace cannot be resolved, is ignored with a `[dsh-tree-drag] …` console warning instead of inserting anything.
- Paths containing control characters or a double quote cannot be written in the `@` reference grammar and are ignored with a warning.
- The plugin only reads the sidebar row attributes and the composer card marker. It does not add a row, button, or menu of its own, and it has no settings.
- Insertion is refused while the composer is submitting or sending (the draft is not editable).

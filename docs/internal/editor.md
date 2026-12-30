# @visor/editor

Visor's in-app code editor and Code view, built on CodeMirror 6, Vim bindings, language servers, and Visor themes, menus, and keybindings. The app compiles this package's TypeScript source directly with no separate build step.

For features and shortcuts, see the [Code view docs](https://visor.chadlefort.com/docs/using/code/) or press Space `?` in the app.

## Where things are

Features live under `src/` with colocated tests and per-feature CSS in `assets/`.

| Directory      | Contents                                                                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `browser/`     | Code view (`CodeBrowser`), panes, splits, file opening, and view state                                                                                      |
| `file-editor/` | `FileEditor`, `useFileEditor`, sessions (`session.ts`), CodeMirror setup (`setup.ts`), saving, drafts, cross-file undo, folds, indent, autosave, and syntax |
| `vim/`         | Vim bindings, composer Vim, text objects, surround, `:` prompt and paths, mappings, and which-key labels                                                    |
| `lsp/`         | Language server client (`file-editor-lsp.ts`), completion, diagnostics, rename, signature help, and lint                                                    |
| `symbols/`     | Symbol map, breadcrumbs, and symbol, reference, and call pickers                                                                                            |
| `finder/`      | File finder, project search, and search-and-replace with preview and undo                                                                                   |
| `tree/`        | File tree and file/directory actions                                                                                                                        |
| `tabs/`        | Tabs, tab menu, recent/reopened files, and Save all                                                                                                         |
| `comments/`    | Inline comments and asking an agent about code                                                                                                              |
| `review/`      | Disk diffs, Accept/Reject, and Compare                                                                                                                      |
| `git/`         | Gutter change markers, popup, and commands                                                                                                                  |
| `run/`         | Running tests and tasks in the side terminal                                                                                                                |
| `open-in/`     | Opening files in VS Code, Zed, Neovim or the system's default app                                                                                           |
| `code-view/`   | Read-only code and diff viewer (`@pierre/diffs`, `@pierre/highlights`, the diff worker pool, and the language list)                                         |
| `copilot/`     | GitHub Copilot ghost text over the language server connection                                                                                               |
| `settings/`    | Per-device editor settings (`store.ts`), such as in-app editing and autosave                                                                                |
| `workspace/`   | Persisted open tabs and splits per project                                                                                                                  |
| `testing/`     | Shared test fixtures, such as a fake `EventSource`                                                                                                          |

Shared root modules:

- `host.tsx` defines `EditorHost`.
- `layout.ts` shares the navigation and symbol map widths through React context.
- `queries.ts` wraps backend requests.
- `tab-commands.ts` lists command IDs.
- `idle-reconnect.ts` holds a language server or Copilot connection and reconnects on the next edit after it stops.
- `while-visible.ts` runs work when the window is shown or focused.

### File sessions

Open file state lives in `file-editor/session.ts` outside React so switching tabs keeps undo history and drafts intact. `FileEditor` renders a session, and `useFileEditor` binds them.

## Using it

The editor never imports the app. The app provides an `EditorHost` once above all editor views:

```tsx
import { EditorHostContext } from '@visor/editor/host';

<EditorHostContext value={editorHost}>
  <App />
</EditorHostContext>;
```

[`apps/app/src/web/code/editor-host.ts`](../../apps/app/src/web/code/editor-host.ts) implements `EditorHost`, supplying navigation, agent actions, comment/diff/Markdown views, directory watching, and the terminal pane.

The iPhone and Mac apps show this same editor in a web view on `/code`. There the app also passes a `surface` (`apps/app/src/web/code/phone-editor.ts`), and Swift draws the tabs and unavailable files, so a change to those needs both sides. Comments differ: on the iPhone, `surface.comments.sheets` hands them to Swift, which draws its own sheets, while the Mac leaves `sheets` out and keeps the editor's own box and cards under the lines.

### Routing and backend

`CodeBrowser` takes view state as props so routing stays in the app via [`apps/app/src/web/code/CodeRoute.tsx`](../../apps/app/src/web/code/CodeRoute.tsx).

`apps/app/src/server/code` owns file I/O, FFF search, and language server processes. It serves only FFF-indexed files so Git-ignored files stay unreachable.

## Working on it

### Package boundaries

- Keep code editing and reading features here. Reusable controls go in [`@visor/ui`](../../packages/ui/README.md); client/server shared rules go in [`@visor/shared`](../../packages/shared/README.md).
- Use relative imports internally. Export only files needed by app code in `package.json`; app tests and fixtures access internal modules via `@visor/editor/testing/<path with extension>`.
- Pass new app dependencies through `EditorHost`, never by importing `apps/app/src/` (enforced by `tooling/lint/package-boundaries.test.ts`).
- Put each new feature in its own directory (see [`AGENTS.md`](../../AGENTS.md)).

### Keys, read-only mode and tests

- Owner keybindings live in `@visor/shared/navigation/keybindings`. Register Space shortcuts via `leader` metadata on commands; Vim bindings and guide labels share `vim/bindings.ts`.
- Every feature must work or hide itself when **Edit files in Visor** is off. Read-only mode still supports navigation, comments, and reviews.
- Colocate editor browser tests beside components, Vim, and LSP modules using a neutral `EditorHost` fixture. App integration tests (leaders, comment delivery, terminal, routes) stay in `apps/app/src/web/code` using package browser fixtures.

### React Aria inside CodeMirror

Never render React Aria `Tabs`, `Select`, `ComboBox`, or `TagGroup` inside CodeMirror content. They mount children in a hidden `<template>` and patch `firstChild`, trapping React's focused contenteditable traversal and crashing outside error boundaries (`contenteditable="false"` doesn't help).

Popovers are safe because they portal to `document.body`, so comments use `MarkdownEditor` in `compact` mode (plain buttons) and `apps/app/src/web/code/ConversationPicker.tsx` uses `DialogTrigger`.

### Vim operator names

Never end a new operator in `a` or `i`. Vim treats a doubled final letter as "this line", so `ga` would make `gaa` swallow `gaaf`. That's why pointing at code uses `gs`.

See [the monorepo guide](monorepo.md) for package structure.

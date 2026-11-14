# @visor/editor

Visor's in-app code editor and Code view, for contributors. It uses CodeMirror 6, Vim bindings, language servers and the app's themes, menus and keys. The app compiles this package's TypeScript source directly; there is no separate build step.

## What it does

| Area         | What you get                                                                                                                                              |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigate     | File tree, fuzzy finder, project search and replace, symbol map, breadcrumbs, go to definition, references, call hierarchy, recent files                  |
| Point agents | Comments on lines or a whole file, sent as one review, with replies and resolving in place. Explain this and Fix this ask about the code under the cursor |
| Review       | Agent edits show live, with Accept and Reject per change. Compare handles a conflict with what's on disk                                                  |
| Edit         | Vim, surround, tag renaming, multi-file undo, autosave, format on save, `.editorconfig`, per-language settings, your own Vim mappings                     |
| Languages    | TypeScript, Rust, Python, Go, JSON, CSS and HTML through language servers, plus `bun lint` errors in the same marks                                       |
| Layout       | Tabs, two panes, a terminal beside the code, and tests and project tasks run in it                                                                        |
| Git          | Change markers, preview and revert a change, blame the line, diff the file                                                                                |

The [Code view docs](https://visor.chadlefort.com/docs/using/code/) describe each of these and its keys. Space `?` lists every key in the app.

## Where things are

Everything's grouped by feature under `src`, with tests beside their source and each feature's CSS in its own `assets`.

| Folder         | Holds                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `browser/`     | The Code view: `CodeBrowser`, the panes and split, opening a file, and where the view remembers it was                                                                                |
| `file-editor/` | The editor itself: `FileEditor`, `useFileEditor`, the session (`session.ts`) and CodeMirror setup (`setup.ts`), saving, drafts, undo across files, folds, indent, autosave and syntax |
| `vim/`         | Vim bindings, the composer's Vim, text objects, surround, the `:` prompt and paths, mappings, and which-key's list of editor keys                                                     |
| `lsp/`         | The language server client (`file-editor-lsp.ts`) and everything built on it: completion, diagnostics, rename, signature help, lint                                                   |
| `symbols/`     | The symbol map, breadcrumbs, and the pickers for symbols, references and calls                                                                                                        |
| `finder/`      | Find files, search across the project, and replace, with its preview and undo                                                                                                         |
| `tree/`        | The file tree, and what you can do with its files and folders                                                                                                                         |
| `tabs/`        | Tabs, their menu, recent and reopened files, and Save all                                                                                                                             |
| `comments/`    | Comments in the file, and asking an agent about the code                                                                                                                              |
| `review/`      | Live changes from disk, Accept and Reject, and Compare                                                                                                                                |
| `git/`         | Change markers, their popup and commands                                                                                                                                              |
| `run/`         | Running tests and tasks in the terminal beside the code                                                                                                                               |
| `open-in/`     | Opening a file in an installed editor, like Zed or VS Code                                                                                                                            |
| `code-view/`   | The read-only code and diff display: Pierre, Shiki and the highlighting worker                                                                                                        |

The root holds shared code:

- `host.tsx` defines the app integration.
- `queries.ts` makes backend requests.
- `tab-commands.ts` lists command IDs.
- `settings/store.ts` holds this device's editor settings, like whether it edits in Visor.

### File sessions

Start with `file-editor/session.ts` to understand open files. Sessions live outside React so switching tabs does not lose state. `FileEditor` renders the session; `useFileEditor` connects them.

## Using it

The editor never imports the app. What it needs comes through an `EditorHost`, which the app provides once, above everything that uses the editor:

```tsx
import { EditorHostContext } from '@visor/editor/host';

<EditorHostContext value={editorHost}>
  <App />
</EditorHostContext>;
```

The app's host is [`apps/app/src/web/code/editor-host.ts`](../../apps/app/src/web/code/editor-host.ts). It supplies:

| Host field                                              | What it's for                                                   |
| ------------------------------------------------------- | --------------------------------------------------------------- |
| `navigation`                                            | Explicit ownership of file opening, arrivals and editor dialogs |
| `agent`                                                 | Which conversation to ask, asking it, or starting a new chat    |
| `CommentEditor`, `CommentCard`                          | Writing and showing a comment                                   |
| `SentCommentCard`, `AgentCommentCard`, `FolderComments` | Comments that have gone to an agent or come from one            |
| `DiffModal`, `MarkdownPreview`, `OpenInPi`              | A diff, Markdown, and getting to the Code view                  |
| `watchFolderChanges`                                    | Hearing what changes on disk                                    |
| `TerminalPane`                                          | A shell in the place of a second editor                         |

### Routing and backend

`CodeBrowser` receives view state as props, keeping the router in the app. [`apps/app/src/web/code/CodeRoute.tsx`](../../apps/app/src/web/code/CodeRoute.tsx) drives it from the URL:

```tsx
<CodeBrowser
  search={search}
  navigate={(change) => void navigate({ search: (previous) => ({ ...previous, ...change }) })}
  folder={folder}
  folders={folders}
  close={close}
  docked={Boolean(docked)}
  closeDocked={() => setDocked(undefined)}
/>
```

The app's `apps/app/src/server/code` backend owns file reads and saves, FFF search and language server processes. It serves only files FFF lists, so Git-ignored files stay out of reach.

## Working on it

### Package boundaries

- Put code editing and reading features here. Reusable UI belongs in [`@visor/ui`](../../packages/ui/README.md); rules also needed by the server belong in [`@visor/shared`](../../packages/shared/README.md).
- Use relative imports within the package. Add a file to `package.json` exports only when app code needs it. App tests and fixtures reach anything else through `@visor/editor/testing/<path with extension>`, which only test and fixture files may import.
- Add app dependencies through `EditorHost`, never an import from `apps/app/src/`. `tooling/package-boundaries.test.ts` enforces this.
- Give new features their own folder. See [`AGENTS.md`](../../AGENTS.md).

### Keys, read-only mode and tests

- The owner's keymap lives in `@visor/shared/keybindings`. A new Space key is offered by its command registration through `leader` metadata. Editor Vim bindings and guide labels share `vim/bindings.ts`.
- Features must work or hide themselves when Edit files in Visor is off. Read-only files still support navigation, comments and reviews.
- Editor browser tests live beside the components and Vim or LSP sources. Their fixtures supply a neutral `EditorHost` and local UI preferences. App integration tests for leaders, comment delivery, terminal and routes stay in `apps/app/src/web/code` and use the package browser harnesses.

### React Aria inside CodeMirror

Don't render React Aria's `Tabs`, `Select`, `ComboBox` or `TagGroup` inside CodeMirror's content. They render their children into a hidden `<template>` where they're placed, and React Aria patches `firstChild`, so React's traversal through a focused contenteditable enters the template and can't get out. The commit throws outside any error boundary and the page stops updating until reload. `contenteditable="false"` on the widget doesn't help; popovers are safe because they render in the page's body. That's why comments use `MarkdownEditor`'s `compact` mode (plain buttons for Write and Preview) and `ConversationPicker.tsx` uses a `DialogTrigger`.

### Vim operator names

New operators must not end in `a` or `i`: Vim treats a repeated last letter as "this line", so an operator like `ga` would make `gaa` swallow `gaaf`. That's why pointing at code is `gs`.

The rest of the structure is in [the monorepo guide](monorepo.md).

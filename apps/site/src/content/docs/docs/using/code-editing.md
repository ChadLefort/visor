---
title: 'Code: editing and saving'
description: Save files, format on save, set indentation, edit with Vim and replace across files.
---

Enable **Edit files in Visor** in Settings, Editor to edit files. The setting is off by default and the same on every device. The other editor settings on these pages show in Settings, Editor only while it is on.

## Save a file

| Command                       | Result                                                    |
| ----------------------------- | --------------------------------------------------------- |
| `:w`, Ctrl+S, ⌘S, Space `f s` | Save                                                      |
| `:w!`                         | Overwrite current file                                    |
| `:w path`                     | Write copy, stay on current file                          |
| `:saveas path`, **Save as…**  | Save new file and switch tab; keep old file as last saved |
| `:wa`, **Save all**           | Save every edited tab and report failures                 |

**Save as…** and **Save all** are in the web app's palette. In the Mac app, use `:saveas path` and `:wa`.

Writing to another path never overwrites an existing file, even with `:w! path`. Saves check file revisions and offer Overwrite, Reload, or Compare on disk changes; see [disk conflicts](/docs/using/code-review/#resolve-a-save-conflict).

Edits and undo persist across tab switches. Leaving the page with unsaved edits prompts first.

### Formatting and autosave

Saving runs Bun's formatter using Prettier, oxfmt, or `bunfig.toml` config, keeping line endings and skipping unconfigured or unformattable files. Disable it in Settings, Editor, **Format on save**. Visor runs `prettier.config.js` in a minimal environment.

Autosave is off by default and the same on every device. It saves 1 second after typing pauses or on file or window blur, using normal revision checks and formatting. With Vim on, it waits for insert mode, selections, and incomplete commands to end, and skips conflicts and read-only files.

## Indentation and language preferences

Indentation follows this order:

1. Project `.editorconfig`.
2. The file's existing tabs or spaces.
3. Per-language settings.
4. Two spaces, or the language tools' default.

Visor reads `indent_style`, `indent_size`, `tab_width`, and `end_of_line` from `.editorconfig` files up to the project root, including `root = true`, globs, and Git-ignored `.editorconfig` files. Lookup runs after opening, so indentation can update just afterward. `end_of_line` applies only to files without line endings.

Settings, Editor, **Languages** sets width, tabs or spaces, wrap, and format-on-save per language, the same on every device. Leave a field on Default to follow the rules above. Space `u w` or `:set wrap` updates that language's wrap choice.

## Vim editing

`u` undoes an entire edit. Yanks copy to the system clipboard and [queue code context](/docs/using/code-review/#attach-code-to-the-next-message).

Search and command boxes open over the file, scrolling keeps 4 lines around the cursor, and yanks flash briefly. With Vim on, Tab indents in insert mode and moves focus otherwise. Without Vim, Tab indents and Ctrl+M, or ⇧⌥M on macOS, switches Tab to moving focus.

| Key                                | Edit                                           |
| ---------------------------------- | ---------------------------------------------- |
| `gcc`, `gc` + motion/selection     | Toggle code comment                            |
| Ctrl+/, ⌘/ without Vim             | Toggle code comment                            |
| Alt-j / Alt-k                      | Move lines; Alt+arrow without Vim              |
| `za`, `zc`, `zo`, `zR`, `zM`       | Toggle, close, open, open all, close all folds |
| `s` + characters + label           | Jump to a match on screen, like `flash.nvim`   |
| Space `u w`, `:set wrap`           | Wrap long lines                                |
| Space `u L`, `:set relativenumber` | Relative line numbers; `:set number` restores  |
| Space `u g`                        | Toggle indent guides                           |

After `s`, labels skip any letter that could continue the search, so typing more narrows the matches. Esc cancels, and in visual mode the selection extends to the label. `s` replaces Vim's substitute; use `cl` instead.

Wrap, relative numbers, and indent guides are also in Settings, Editor. The status line shows language, indentation, line endings, encoding, and selection size.

### Text objects and surround

LazyVim `mini.ai` text objects work with operators and visual mode, matching the nearest or next object:

| Object   | Meaning        |
| -------- | -------------- |
| `q`      | Quotes         |
| `b`      | Brackets       |
| `a`      | Argument       |
| `f`      | Function       |
| `c`      | Class          |
| `o`      | Block          |
| `u`, `U` | Call           |
| `d`      | Digits         |
| `e`      | Part of a name |
| `g`      | Whole file     |

Surround uses `vim-surround` keys because `gs` queues chat context:

- `ys` + motion + char adds a surround; `yss` surrounds the line.
- `ds` + char deletes one.
- `cs` + old + new changes one.
- `S` + char surrounds a visual selection.

Each surround is one undo step and repeats with `.`. Opening `(`, `[`, and `{` pad with spaces; closing `)`, `]`, `}`, and aliases `b`, `r`, `B` do not. Use `t` or `<` for tags, such as `cst<div>`, ending with Enter to keep attributes. `ds` and `cs` only match around the cursor or later on the same line.

### Brackets, tags and folds

Brackets, quotes, and HTML, XML, and JSX tags auto-close. Renaming a tag updates its partner in one undo step via syntax parsing, without a language server. A Vim operator editing a same-line closing tag changes only that tag to keep cursor placement accurate, while normal typing updates both.

Click the fold column to toggle blocks. `j` and `k` step over closed folds as one line, `dd` and `yy` take the whole fold, entering expands it, and comments on folded lines stay visible below.

### Custom mappings and non-Vim selections

Settings, Editor, **Vim mappings** accepts mappings like insert `jk` to `<Esc>` or normal `Y` to `y$`. Changes apply immediately and sync across linked instances. Invalid mappings show an inline error; overriding a Space leader requires confirming once. [Markdown boxes and the composer](/docs/using/conversations/#vim-in-text-boxes) use separate Vim behavior.

Without Vim, ⌘D or Ctrl+D selects the next match, ⌘-click adds a cursor, and Alt-drag makes a rectangular selection. Comments and context menus act on the main selection.

## Replace in files

The Grep finder supports Match case with Alt+C, Whole word with Alt+W, and path globs like `src/**, !*.test.ts`.

1. Press Space `s r`, ⌘⇧H, Ctrl+Shift+H, or run **Replace in files** from the web app's palette.
2. Enter a replacement to preview matches; regex mode supports `$1`.
3. Exclude matches or files with checkboxes, Alt+X, or Space in Vim normal mode.
4. Press Enter or ⌘Enter; multi-file replacements confirm first.

Replacement requires editing on and does not work in fuzzy search.

Visor sends exact edits with each file's revision through normal save checks, processing 500 lines per batch; run Replace again for remaining matches. Files with unsaved tabs, changed revisions, binary content, or sizes over 2 MB are skipped and listed, while clean open tabs update live. Click Undo or press Alt+U to restore unchanged files before changing the query or replacement.

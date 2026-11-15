---
title: 'Code: editing and saving'
description: Save files, format on save, set indentation, edit with Vim and replace across files.
---

Enable **Edit files in Visor** in Settings, Editor to change files. The setting is off by default and per device.

## Save a file

| Command                                  | Result                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `:w`, Ctrl+S, ⌘S or Space `f s`          | Save                                                                                  |
| `:w!`                                    | Overwrite the current file                                                            |
| `:w path`                                | Write a new copy and stay on the current file                                         |
| `:saveas path` or Save as in the palette | Save a new file and replace the current tab with it; leave the old file as last saved |
| `:wa` or Save all in the palette         | Save every edited tab, visible or not, and name any failures                          |

Writing to another path never overwrites an existing file, even with `:w! path`. All saves use revision checks. If disk contents changed while you had unsaved edits, Visor offers Overwrite, Reload or Compare. See [disk conflicts](/docs/using/code-review/#resolve-a-save-conflict).

Edits and undo history stay when you switch files. Leaving the page with unsaved edits asks first.

### Formatting and autosave

Saving runs Bun's formatter with the project's Prettier, oxfmt or `bunfig.toml` settings. It preserves line endings and leaves files unchanged if it cannot format them. Visor doesn't format a project without formatter settings. Settings, Editor, **Format on save** disables it.

A project's `prettier.config.js` is executable code. Formatting runs it with a limited environment containing only what it needs.

Autosave is off by default and saved per device. It can save one second after typing stops, or when leaving a file or window. It uses the same checks and formatter as a manual save.

With Vim on, autosave waits for insert mode, selections and incomplete commands to finish. It never saves or formats underneath your typing, over a displayed conflict or in a read-only file. The status line shows Saving and Saved.

## Indentation and language preferences

New indentation follows this order:

1. Project `.editorconfig`.
2. The file's existing tabs or spaces.
3. Per-language settings.
4. Two spaces, or the language tools' expected default.

`.editorconfig` wins if the file disagrees. Visor reads `indent_style`, `indent_size`, `tab_width` and `end_of_line`, including `root = true` and glob sections, from the file's folder up to the project root, never beyond it. `end_of_line` only decides for a file without line endings yet. A save can't mix them.

Opening a file does not wait for these settings, so indentation may update just afterward. The server reads only files named `.editorconfig` inside the folder, ignored or not, and returns only those four settings.

Settings, Editor, **Languages** sets per-device indentation width, tabs or spaces, wrap and format-on-save for each language. Leaving a value at Default follows the rules above. Space `u w` or `:set wrap` updates the language's wrap choice when it has one.

## Vim editing

One `u` undoes a whole change. Yanks reach the system clipboard and also [queue code context](/docs/using/code-review/#attach-code-to-the-next-message).

Search and commands appear in a box over the file, like LazyVim's Noice and Visor's palette search. The box, cursor and line number use the mode's color. Scrolling keeps four lines around the cursor, and a yank briefly highlights its text.

With Vim on, Tab indents only in insert mode and otherwise moves focus. With Vim off, Tab indents. Ctrl+M, or ⇧⌥M on macOS, makes it move focus instead.

| Key                                   | Edit                                                         |
| ------------------------------------- | ------------------------------------------------------------ |
| `gcc` or `gc` with a motion/selection | Toggle code comment                                          |
| Ctrl+/ or ⌘/ without Vim              | Toggle code comment                                          |
| Alt-j / Alt-k                         | Move lines; without Vim use Alt+arrow                        |
| `za`, `zc`, `zo`, `zR`, `zM`          | Toggle, close, open, open all or close all folds             |
| Space `u w` or `:set wrap`            | Wrap long lines                                              |
| Space `u L` or `:set relativenumber`  | Relative line numbers; `:set number` restores normal numbers |
| Space `u g`                           | Toggle indent guides                                         |

Wrap, relative numbers and guides are also in Settings, Editor. The status line shows language, indentation, line endings, encoding and selection size.

### Text objects and surround

LazyVim's mini.ai text objects work with operators or visual mode. Each takes the nearest object or the next one.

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

Surround uses vim-surround keys because `gs` queues context for a message:

- `ys` plus a motion and character adds a surround, and `yss` uses the line.
- `ds` plus a character removes one.
- `cs` plus old and new characters changes one.
- `S` plus a character surrounds a selection.

Each surround is one undo step and repeats with `.`. Opening `(`, `[` and `{` add or remove padding spaces. Closing `)`, `]`, `}` and aliases `b`, `r`, `B` do not. Other punctuation goes on both sides.

`t` or `<` selects a tag. `cst<div>` replaces one, and ending the name with Enter keeps its attributes. `ds` and `cs` use the surround around the cursor, or the next on the same line, never anything farther away.

### Brackets, tags and folds

Brackets and quotes close automatically. HTML and JSX tags close automatically too, and renaming a tag renames its partner as one undo step. This uses syntax rather than a language server and works in HTML, XML and JSX.

A Vim operator editing a closing tag on the same line as its opening tag only edits that tag. Moving the line under Vim would misplace its cursor. Ordinary typing still updates both tags.

The fold column also opens and closes blocks. `j` and `k` treat a closed fold as one line, and `dd` and `yy` take the whole fold. Moving into it opens it. Comments on folded lines remain visible just below the fold.

### Custom mappings and non-Vim selections

Settings, Editor, **Vim mappings** accepts mappings such as insert-mode `jk` to `<Esc>` or normal-mode `Y` to `y$`. They apply to open files right away. Visor saves them with your keys, which linked instances share.

Invalid mappings show an inline error and can still be removed. A mapping that overrides a Space leader key names it and asks you to add the mapping again. Once confirmed, it wins.

The Code editor has the full mappings interface. [Markdown boxes and the composer](/docs/using/conversations/#vim-in-text-boxes) have their own Vim behavior.

With Vim off, ⌘D or Ctrl+D selects the next match, ⌘-click adds a cursor and Alt-drag makes a rectangular selection. Comments and context-menu actions use the main selection.

## Replace in files

The Grep finder supports Match case with Alt+C, Whole word with Alt+W and paths such as `src/**, !*.test.ts`.

1. Use Space `s r`, ⌘⇧H, Ctrl+Shift+H or **Replace in files** in the palette.
2. Enter a replacement. Each match previews its replacement, and regex mode supports `$1`.
3. Exclude matches or files with their checkboxes, Alt+X or Space in Vim normal mode.
4. Press Enter in the field or ⌘Enter. Replacing in more than one file asks for confirmation.

Replacement requires editing to be on. Fuzzy search has no replacement because it has no exact text.

Visor rereads each file and sends it with its revision and exact edits. The server does not search, and every normal save check applies. Visor skips and names files with unsaved tab edits, changed disk revisions, binary content or sizes over 2 MB. Other files continue. Clean open tabs show the replacement.

The result's Undo or Alt+U restores text through the same checks. It fails for files changed since. Undo disappears when the search or replacement changes.

Replacement processes 500 lines at a time so every changed match has been shown. It reports remaining matches. Replace again to continue.

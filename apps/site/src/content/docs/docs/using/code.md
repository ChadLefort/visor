---
title: 'Code: files, tabs and panes'
description: Open files in the Code view, work with tabs and split panes, manage the file tree and run tests.
---

![The Code view, with the project's file tree and src/chambers.ts open in the editor](../../../../assets/screenshots/code.webp)

## Open a file

Code uses CodeMirror with syntax colors from `@pierre/highlights`, tokenized in a worker. Enable **Edit files in Visor** in Settings, Editor to edit files; it is off by default and the same on every device.

Read-only mode keeps comments, chips, `:ask`, tabs, Vim motions, yanks, the context menu, and disk updates. Typing, saving, tree edits, rename, code actions, and the touch keyboard stay off.

Reading a file does not start a language server. Running `gd`, `gr`, `K`, or symbol search starts one; see [language-server lifetime](/docs/using/code-intelligence/#server-lifetime-and-failures).

- Click inline chat references like `src/app.ts:12` to open at that line.
- Run `:e path` with Tab completion to open a file.
- Press Space `f r` for this project's recent files, per device.
- Press Space `f n` or use the palette to create a file when editing is on.

Palette commands on the Code pages are in the web app. The Mac app's Command Menu (⌘P) has no editor commands.

In the web app, toggle the file tree from the sidebar rail, or from the Code toolbar on phones. In the Mac app the tree is the sidebar, which ⌘E toggles. In a split window, a Code pane without the sidebar has a **Show file tree** button. Press Space `?` for all shortcuts; which-key shows leader sequences plus `g`, `[`, `]`, and text objects.

## File limits and previews

Code opens indexed files only and excludes Git-ignored paths. Saves only replace indexed UTF-8 text files up to 2 MB.

| File                                          | Behavior                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| UTF-8 text up to 2 MB                         | Editable when editing is on                                                |
| Non-UTF-8 text                                | Read-only; UTF-16 by BOM, else Windows-1252 if no NUL bytes                |
| Text 2 MB to 50 MB                            | Streams read-only; no syntax colors, Git marks, LSP, preview, or retention |
| Text over 50 MB or binary                     | Not shown                                                                  |
| Indexed PNG, JPEG, GIF, WebP, SVG up to 20 MB | Fitted to pane; never loaded via symlink                                   |

Other views and finder previews redirect large text files to Code.

SVG opens as an image under a script-blocking policy; press Space `c p` or click the status-line eye to view source text. In Markdown, those same controls overlay a preview preserving cursor, scroll, and undo, with Esc returning to source. External images stay blocked, and project file links open in Code.

## Tabs

Tabs persist per project and device with cursor, scroll, and undo history. The status line says **Unsaved** when a file has unsaved edits, and in the web app its tab shows a dot. Closing unsaved tabs prompts, and deleted files drop their tabs unless unsaved.

Right-click a tab to close it or the others, or to copy its path. In the web app you can also close the tabs to its left or right, reveal it in the tree, and drag tabs to reorder them. In the Mac app, dragging a tab opens it in its own [pane](#split-panes).

| Key                               | Action                                      |
| --------------------------------- | ------------------------------------------- |
| `gt`, `]b`, `L` / `gT`, `[b`, `H` | Next / previous tab                         |
| `]B` / `[B`                       | Reorder tab                                 |
| `:bd`, Space `b d`                | Close tab                                   |
| `:q`                              | Close tab when not split                    |
| Space `b b`, Space `` ` ``        | Last tab                                    |
| Space `b o`                       | Close other tabs                            |
| Space `b l` / `b r`               | Close tabs left / right                     |
| Space `,`                         | List tabs                                   |
| Space `b u`                       | Reopen closed tab                           |
| `:qa`                             | Close all tabs, prompting if unsaved        |
| `:wqa`                            | Save all and close; leave failed saves open |

Bulk close skips unsaved tabs. Reopen history persists per project and device and skips missing files. ⌘⇧T or Ctrl+Shift+T also reopens when not captured by the browser; browsers reserve ⌘⇧T, and Ctrl+Shift+T off macOS. In the Mac app, ⌘⇧T first reopens a pane you closed.

## Split panes

Code supports up to two panes sharing one tab list per project. Phones use one pane.

| Command                        | Action                         |
| ------------------------------ | ------------------------------ |
| `:vs`, Space `\|`, Space `w v` | Split right                    |
| `:sp`, Space `-`, Space `w s`  | Split below                    |
| Ctrl-H/J/K/L, Ctrl-W h/j/k/l   | Move between panes with Vim on |
| Ctrl-W `w`, Space `w w`        | Switch pane                    |
| `:q`, Space `w d`, pane X      | Close pane, keep tab           |

Splits open the current file unless given a path like `:vs src/a.ts`. Moving left from the first pane focuses the tree. Browsers outside macOS reserve Ctrl-W, while the desktop app passes it through.

The web app and the Mac app also split the whole window into [panes that hold any page](/docs/using/panes/), with Code in one of them. In the Mac app, drag in a tab or a file from the tree to open it in a pane. There, Ctrl-H/J/K/L and Ctrl-W h/j/k/l go to the sidebar or a neighboring pane first, and Ctrl-W `w` or Space `w w` switches between the editor's own two panes.

Open actions target the focused pane, and closing a tab updates every pane showing it. Drag the divider to resize; splits persist per project and device. One file in both panes shares text, saves, comments, and disk updates, with independent cursor, folds, Vim mode, and pane-local `u` undo.

## File tree

Long names truncate in the middle to keep extensions visible.

In the Mac app, right-click a file to open it, preview it with **Quick Look**, open it in your desktop editor or copy its path. **Collapse all** is beside **Files**. The rest of this section, including renaming, moving and trashing files, is about the web app.

With editing on, right-click a row or empty space for actions, or focus a row for keyboard shortcuts.

| Action           | Key or behavior                                    |
| ---------------- | -------------------------------------------------- |
| New file         | `a`; accepts paths and creates directories         |
| New directory    | `A`; accepts nested paths                          |
| Rename           | `r` or F2                                          |
| Move             | Drag into directory, or Move with destination path |
| Move to Trash    | `d`; confirms first                                |
| Undo tree action | `u`, or Undo notice within 15s                     |
| Filter tree      | `/`; arrows pick, Enter opens, Esc clears          |

Tree `/` filters files and directories without replacing Vim `/` in the editor.

Visor finds empty directories with a bounded disk scan skipping `.git` and Git-ignored paths. Deep directories in large repos may be missed, and external directory changes can lag. Empty directories can be moved or trashed.

### Select and move several files

Select multiple rows with Shift-click, ⌘-click, Ctrl-click, or `v` with `j`/`k`; press `v` or Esc to finish.

Trash confirms once with the count. Dragging moves all selected rows in one operation and language-server request, or cancels if any item cannot move.

Moves carry open tabs and pending comments. For TypeScript and JavaScript, Visor updates imports across the project, starting the language server if needed and timing out after 10 seconds. Unsaved edits block moves.

### Trash, undo and path safety

Trash closes open tabs and uses Finder Trash on macOS 15+ or freedesktop.org Trash on Linux; if unavailable, files stay put.

- **Undo.** Move, rename, new file, new directory, and Linux trash notices offer Undo for 15 seconds. Move undo reverts import edits; new items trash only if empty and clean.
- **Restore.** Linux restores to the original unoccupied path. macOS `/usr/bin/trash` cannot undo, so restore manually from Finder Trash.
- **Safety.** Mutations and undo never overwrite existing items, escape the project directory, enter `.git`, or touch Git-ignored paths.

The menu also offers **Duplicate** under a free name, **Collapse all**, **Copy path**, and your desktop editor. In read-only mode, Copy path, Collapse all, your configured external desktop editor (such as Open in VS Code, Zed, Neovim, or the system default app), and the status-line editor button remain available.

## Terminal and test commands

Press Space `f t`, Ctrl-/ with Vim on, or the status-line button to toggle the directory's terminal below or in place of the second pane. In the web app it shares the docked terminal's shell. Without Vim, Ctrl-/ toggles comments.

| Key         | Command typed in terminal                                  |
| ----------- | ---------------------------------------------------------- |
| Space `t r` | Test around cursor                                         |
| Space `t t` | Whole test file                                            |
| Space `r t` | Selected package.json script, Makefile, or justfile target |

Cursor stays in the editor. Visor finds tests by indentation around `it`, `test`, `describe`, `#[test]`, `def test_`, or `func Test`, choosing Bun, Vitest, Jest, Cargo, pytest, or Go from project config, `package.json`, and lockfiles.

Script lookup walks up to the project root. Visor clears a partial prompt before typing into the active shell. Works with editing off.

In Code, Space `f s` saves, Space `r r` finds references, and Space `t` starts test keys instead of the app terminal toggle.

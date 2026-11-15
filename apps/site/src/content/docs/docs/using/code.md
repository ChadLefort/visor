---
title: 'Code: files, tabs and panes'
description: Open files in the Code view, work with tabs and split panes, manage the file tree and run tests.
---

![The Code view, with the project's file tree and src/chambers.ts open in the editor](../../../../assets/screenshots/code.webp)

## Open a file

Code uses the same CodeMirror editor whether editing is on or off. Syntax colors come from the theme's Shiki palette, as in diffs, with tokenization in a worker.

Settings, Editor, **Edit files in Visor** controls changes, not which editor you see. It is off by default and saved per device. In read-only mode, comments, chips, `:ask`, tabs, Vim motions, yanks, the context menu and disk updates still work. Typing, saving, tree mutations, rename and code actions are disabled. Touching a read-only file does not bring up the keyboard.

Reading alone does not start a language server. A request such as `gd`, `gr`, `K` or symbol search starts it; see [language-server lifetime](/docs/using/code-intelligence/#server-lifetime-and-failures).

Inline file references in conversations, such as `src/app.ts:12`, open Code at that line. `:e path` opens a project file, with Tab completing its path. Space `f r` lists this project's recently opened files, newest first, per device. Space `f n` or the palette creates a file when editing is enabled.

In Code, the sidebar toggle controls the file tree. On wider windows it sits in the rail, where other views have it, as Collapse files or Show files. On phones it's in Code's toolbar. Space `?` lists all keys, and which-key shows editor leader sequences plus continuations for `g`, `[`, `]` and text objects.

## File limits and previews

Code only opens indexed files. Git-ignored files stay out, and saves only replace listed text files.

| File                                            | Behavior                                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| UTF-8 text up to 2 MB                           | Editable when editing is enabled                                                                                       |
| Non-UTF-8 text                                  | Read-only; UTF-16 is detected by its byte order mark, otherwise text without NUL bytes uses Windows-1252               |
| Text between 2 MB and 50 MB                     | Streams into Code read-only; no syntax colors, Git marks, language server or preview; not retained when switching away |
| Text over 50 MB or binary files                 | Not shown                                                                                                              |
| Indexed PNG, JPEG, GIF, WebP or SVG up to 20 MB | Image fitted to the pane, never loaded through a link                                                                  |

Other views, including finder previews, direct large text files to Code. Saving remains limited to 2 MB, and non-UTF-8 saves are refused.

SVG opens as an image. It only loads through an image tag under a policy that blocks scripts. The status-line eye or Space `c p` switches to its text.

In Markdown, the same controls render a preview over the editor without losing cursor, scroll or undo. Esc returns to editing. Preview images do not load because they could reach outside the folder. Links to project files open them.

## Tabs

Tabs persist per project and device, keeping cursor, scroll and undo. A dot marks unsaved edits. Closing an edited tab asks first. A removed file loses its tab unless it has unsaved edits.

Right-click a tab to close it, its neighbors or the others, copy its path or reveal it in the tree. Drag a tab onto another to take its place.

| Key                               | Action                                         |
| --------------------------------- | ---------------------------------------------- |
| `gt`, `]b`, `L` / `gT`, `[b`, `H` | Next / previous tab                            |
| `]B` / `[B`                       | Move the tab along the list                    |
| `:bd` or Space `b d`              | Close tab                                      |
| `:q`                              | Close tab when there is no split               |
| Space `b b` or Space `` ` ``      | Return to last tab                             |
| Space `b o`                       | Close other tabs                               |
| Space `b l` / `b r`               | Close tabs to the left / right                 |
| Space `,`                         | List tabs                                      |
| Space `b u`                       | Reopen last closed tab                         |
| `:qa`                             | Close all tabs, asking about each unsaved file |
| `:wqa`                            | Save then close; leave failed saves open       |

Bulk close-other/left/right actions leave unsaved tabs open. Reopen history is per project and device and skips missing files. ⌘⇧T or Ctrl+Shift+T also reopens where the key reaches Visor. Browsers keep ⌘⇧T, and Ctrl+Shift+T off macOS, for themselves.

## Split panes

There are at most two panes, with one shared tab list per project. Phones have one pane.

| Command                             | Action                           |
| ----------------------------------- | -------------------------------- |
| `:vs`, Space `\|` or Space `w v`    | Split right                      |
| `:sp`, Space `-` or Space `w s`     | Split below                      |
| Ctrl-H/J/K/L or Ctrl-W then h/j/k/l | Move between panes with Vim on   |
| Ctrl-W `w` or Space `w w`           | Switch pane                      |
| `:q`, Space `w d` or pane X         | Close pane, leaving its tab open |

A split opens the same file unless given a path, such as `:vs src/a.ts`. Moving left from the first pane reaches the tree. Browsers outside macOS reserve Ctrl-W, but the desktop app doesn't.

Tabs, tree, finder and all file-opening actions target the focused pane. The other pane's tab is lightly marked. Closing a tab moves every pane showing it. Drag the divider to resize. The split persists per project and device.

The same file in both panes shares text, saves, comments and disk changes. Each pane keeps its cursor, folds and Vim mode. `u` undoes only edits typed in that pane. Its undo steps go with it when it closes.

## File tree

Folders show a folder icon after their chevron, open while expanded, here and in the changed files tree of diffs and pull requests. Long names are cut in the middle with an ellipsis, keeping the extension.

With editing enabled, right-click a row or the space below the rows for file actions. Focus a row to use the keys below.

| Action           | Key or behavior                                                           |
| ---------------- | ------------------------------------------------------------------------- |
| New file         | `a`; accepts a full path and creates needed folders                       |
| New folder       | `A`; accepts nested paths                                                 |
| Rename           | `r` or F2; edits the row                                                  |
| Move             | Drag into a folder, or choose Move and type a destination                 |
| Move to Trash    | `d`; asks first                                                           |
| Undo tree action | `u`, or the notice's Undo within 15 seconds, where supported              |
| Filter tree      | `/`; arrows select results, Enter opens, Esc clears and returns tree keys |

Tree filtering matches files and folders. It does not replace Vim's `/` search when the editor has focus.

Visor finds real empty folders with a bounded disk scan beside the index. It excludes Git-ignored paths and `.git`. Time and folder-count limits mean some deep folders may not appear in huge repositories, and folders made outside Visor may take a while to show. Empty folders can be moved or trashed like other rows.

### Select and move several files

Shift-click, ⌘-click or Ctrl-click selects rows without opening them. With keys, `v` marks a row, `j` and `k` extend selection, and `v` or Esc ends it.

Trash asks once and names the count. Dragging moves the selection as one operation with one language-server request, or moves none if one cannot move. Other row mutations return when only one row is selected.

Moves carry open tabs and waiting comments. For TypeScript and JavaScript, Visor updates imports across the project, starting the language server if needed. It abandons import updates after ten seconds rather than holding up the move. Unsaved edits block a move until saved, as with language-server rename.

### Trash, undo and path safety

Trash closes tabs and uses the system Trash: Finder on macOS 15 or newer, or the freedesktop.org Trash on Linux. If trashing is unavailable, the file stays in place.

Move, rename, new file, new folder and trash notices offer Undo for 15 seconds where supported. Undo runs the same checks as the original action. Undoing a move also applies import edits. A newly created file or folder is trashed only if it is still empty and has no pending unsaved edits.

Linux restores trash using its info file, only to the original path and never over an existing item. macOS's `/usr/bin/trash` can't restore, so on macOS the trash notice offers no Undo. It points you to the Trash.

Tree mutations never replace existing items, leave the folder, enter `.git`, or touch or create Git-ignored paths. Undo has the same restrictions.

The menu also offers Duplicate, which copies a file beside itself under a free name without replacing anything, and Collapse all. Copy path, Collapse all and the installed desktop editor remain available with editing off. The file action then reads **Open in Visor**, and the status line retains the installed-editor button.

## Terminal and test commands

Space `f t`, Ctrl-/ with Vim on, or the status-line button toggles this folder's terminal beside the file. It opens below, or replaces the second pane until hidden. It uses the same shell as the docked terminal. With Vim off, Ctrl-/ still toggles code comments.

| Key         | Command typed in the terminal                                      |
| ----------- | ------------------------------------------------------------------ |
| Space `t r` | Test around the cursor                                             |
| Space `t t` | Whole test file                                                    |
| Space `r t` | A selected package.json script, Makefile target or justfile target |

The cursor stays in the editor so you can run the key again. Visor finds tests by indentation around `it`, `test`, `describe`, `#[test]`, `def test_` or `func Test`. It reads project config, package.json and lockfiles to choose Bun, Vitest, Jest, Cargo, pytest or Go. If nothing identifies the test command, it types nothing.

Script/target discovery walks from the file's folder up to the project root. Nothing runs unless you press these keys. Visor clears a half-typed prompt first, but whatever is running in the shell receives the input as if you typed it. These actions work with editing off.

In Code, Space `f s` saves, Space `r r` finds references and Space `t` introduces test keys rather than the app-wide terminal toggle.

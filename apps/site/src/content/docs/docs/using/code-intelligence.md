---
title: 'Code: language tools'
description: Language servers, suggestions, navigation, symbols, rename, lint and Copilot in the Code view.
---

## Language servers and trust

TypeScript and JavaScript use the bundled TypeScript 7 language server. Other languages use installed servers:

| Language        | Server                       |
| --------------- | ---------------------------- |
| Rust            | rust-analyzer                |
| Python          | pyright or basedpyright      |
| Go              | gopls                        |
| JSON, CSS, HTML | vscode-langservers-extracted |

Visor looks on the login shell's PATH, captured when the backend starts, then in Homebrew, Cargo and Go install locations. It does not bundle these optional servers.

Without a server, the file stays plain and shows no error. **Language server status** in the palette, or a key requiring the server, explains what to install. Files without a server can suggest words from the file with insert-mode Ctrl-N or Ctrl-Space.

The page names a language, and the backend selects the program and settings. Requests cannot choose an executable. Servers get a small environment with only what they need, plus relocated Rust or Go toolchain paths when needed. They never get a token.

Language servers can execute project code like a normal editor. For example, rust-analyzer reads `rust-analyzer.toml` and runs `cargo check` on save, including build scripts and macros.

### Indexed-file boundary

Servers accept questions only about indexed files inside their folder. For a definition in an ignored file such as `node_modules`, the status line names it instead of opening it. References there are left out. An indexed file's hover and diagnostics can still show types imported from an ignored file.

## Suggestions and navigation

Suggestions open while typing, with documentation beside them. Accepting a suggestion from another file adds its import.

| Key                       | Action                                                             |
| ------------------------- | ------------------------------------------------------------------ |
| Ctrl-N / Ctrl-P           | Next / previous suggestion                                         |
| Enter, Tab or Ctrl-Y      | Accept suggestion                                                  |
| Ctrl-E                    | Close suggestions                                                  |
| Ctrl-Space in insert mode | Open suggestions                                                   |
| Esc                       | Close suggestions and leave insert mode                            |
| `gd`                      | Definition                                                         |
| `gy`                      | Type definition                                                    |
| `gI`                      | Implementation                                                     |
| `gr` or Space `r r`       | References with preview; one other reference opens directly        |
| `K`                       | Hover type, using the file's syntax colors                         |
| `gK`                      | Call signature; also appears while typing arguments                |
| `]d` / `[d`               | Next / previous diagnostic                                         |
| `gA`                      | Add the current line's diagnostic to the next message as a comment |
| `gO` or Space `s s`       | File symbols with preview                                          |
| Space `s S`               | Project symbols with preview, excluding unlisted files             |
| Space `x x`               | This file's errors and warnings with preview                       |
| Space `c h`               | Incoming/outgoing calls with preview; Tab switches direction       |
| Space `c R`               | Restart language server                                            |
| Ctrl-O / Ctrl-I           | Back / forward through jumps, across files                         |

Esc dismisses hover and call signatures. Call hierarchy excludes unlisted files. Diagnostics lists contain only the current file because the server has no project-wide report.

Jump history lasts per project until reload. With Vim on, Ctrl-O and Ctrl-I also navigate pages elsewhere, as H and L do, including from the composer's normal mode.

Other uses of the name under the cursor highlight after it settles. Space `u h` enables inlay hints, off by default and saved per device.

Alt-o or Ctrl-Space outside insert mode expands the selection. Alt-i or Backspace while selecting contracts it. This uses the language server if already running, otherwise the syntax tree. Without Vim, only Alt-o and Alt-i apply; insert-mode Ctrl-Space still opens suggestions.

## Symbol panel and breadcrumbs

Space `c s`, the status-line button or the palette opens a nested symbol tree at the code's right edge. Its width and open state persist per device. It starts closed and is omitted on phones.

The panel marks and follows the current symbol, and refreshes after typing pauses and on file switches. It makes no requests unless it or breadcrumbs are enabled. Opening it with editing off starts the language server. If none is available, the panel says so.

Click or Enter jumps to a symbol. Ctrl+L reaches the list from the code. In the list, `j`, `k`, `h`, `l`, `gg` and `G` navigate, `/` or another letter filters, and Esc returns to the code.

Breadcrumbs above the code show the path and enclosing symbols from the same server response. With editing off and no running server, they show no symbols. A symbol crumb jumps to the symbol, and a folder crumb reveals the folder in the tree. Settings, Editor or the palette disables breadcrumbs per device.

## Rename, code actions and undo

These actions require editing to be on:

| Key         | Action                                             |
| ----------- | -------------------------------------------------- |
| Space `c r` | Rename across the project, from a box at the word  |
| Space `c a` | List code actions, such as adding a missing import |
| Space `c o` | Organize imports directly                          |
| Space `c u` | Undo the latest eligible cross-file change         |

Actions edit the open file in place. Changes to other files save immediately through normal save checks, together with the open file unless it already had unsaved edits. An affected other file with unsaved edits blocks the action until saved.

After a cross-file action, the status line offers Undo as long as the open file stays unchanged. Undo restores other files' previous text with revision checks and undoes the open file's part as one ordinary edit. It names any file that changed since or has unsaved edits, and continues with the others. Tree moves use [their own undo](/docs/using/code/#trash-undo-and-path-safety).

## Lint diagnostics

Visor runs `bun lint` for JavaScript and TypeScript after typing pauses, including unsaved edits, only when the project has `[lint]` in `bunfig.toml`, `.oxlintrc.json` or an ESLint config. Biome config doesn't count. Visor doesn't lint projects without lint settings.

Lint marks share TypeScript's diagnostic display and include the rule name. `]d`, `[d`, Space `x x` and `gA` handle them too. Lint does not run with editing off, even if a language server has started.

A project's `eslint.config.js` and lint plugins are code. Linting executes them with a limited environment containing only what they need.

## Copilot suggestions

Copilot suggestions are on by default. GitHub's Copilot language server shows dim inline text after a typing pause, in insert mode when Vim is enabled. Suggestions send what you type to GitHub. The server uses an existing Copilot sign-in from `~/.config/github-copilot`, including one left by another editor.

The desktop app doesn't include the server, which is about 100 MB. Download it from the Tools step of setup, or with **Download Copilot** under the switch in Settings, Editor. Visor fetches the version it was built with from npm, checks it against that release's checksum, and keeps it in `~/.config/visor/copilot-language-server`. **Remove** in Settings, Editor deletes it again; turning suggestions off leaves it in place. A checkout uses the server its own install has.

- Tab accepts the whole suggestion, unless the suggestions menu is open and owns Tab.
- Alt+→ accepts the next word.
- Esc or cursor movement dismisses it.

Settings, Keyboard changes the first two keys. **Copilot suggestions** in Settings, Editor turns it on or off per device, as **Toggle Copilot suggestions** in the palette does. The status line reports when it is signed out.

Copilot runs alongside language servers, one process for each of up to two folders, and only receives indexed files. The backend starts it as Visor in the file's folder. Page requests can't change its sign-in location or settings.

## Server lifetime and failures

With editing enabled, opening a file starts its language server on demand. With editing off, reading alone doesn't start one. Navigation, hover, symbol search or opening the symbol panel does. Once started, it follows the same lifetime rules.

A server stops one minute after its last file closes or after the page has been hidden for a minute. TypeScript, Rust, Python and Go can each use most of a gigabyte on a large repository, so only one of those runs at a time. Another folder, window or language takes it over.

JSON, CSS and HTML keep only open files and allow up to three servers beside the larger one.

If a server exits, its diagnostics and keys disappear and Language server status explains why. After three exits soon after starting, Visor waits five minutes before starting it again. Returning to a window starts the server again, subject to that failure delay.

Diagnostics refresh after edits, when the window returns and every 15 seconds, so agent edits and `git pull` changes appear.

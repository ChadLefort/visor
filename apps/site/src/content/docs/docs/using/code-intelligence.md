---
title: 'Code: language tools'
description: Language servers, suggestions, navigation, symbols, rename, lint and Copilot in the Code view.
---

## Language servers and trust

TypeScript and JavaScript use the bundled TypeScript 7 server. Other languages use installed servers:

| Language        | Server                       |
| --------------- | ---------------------------- |
| Rust            | rust-analyzer                |
| Python          | pyright or basedpyright      |
| Go              | gopls                        |
| JSON, CSS, HTML | vscode-langservers-extracted |

Visor checks the login shell PATH captured at backend start, then Homebrew, Cargo, and Go install directories. These optional servers are not bundled.

When an optional server for a mapped language (`.rs`, `.py`, `.go`, `.json`, `.css`, `.html`) is missing, those files stay plain with no error. For file types without a built-in LSP language mapping, insert-mode Ctrl-N or Ctrl-Space completes words from the file. **Language server status** in the web app's palette, or restarting the server with Space `c R`, says what to install.

The backend selects binaries and settings by language; page requests cannot pick executables. Servers run in a minimal environment with relocated Rust or Go toolchain paths when needed, and never receive tokens. Like any editor, servers can execute project code, such as `rust-analyzer` reading `rust-analyzer.toml` and running `cargo check`, build scripts, and macros on save.

### Indexed-file boundary

Servers only answer queries for indexed files inside the project directory. Definitions in ignored paths like `node_modules` show their path in the status line instead of opening, and references there are omitted. Hover and diagnostics still reflect types imported from ignored files.

## Suggestions and navigation

Autocomplete opens while typing with docs beside it, adding imports for cross-file symbols.

| Key                       | Action                                              |
| ------------------------- | --------------------------------------------------- |
| Ctrl-N / Ctrl-P           | Next / previous suggestion                          |
| Enter, Tab, Ctrl-Y        | Accept suggestion                                   |
| Ctrl-E                    | Close suggestions                                   |
| Ctrl-Space in insert mode | Open suggestions                                    |
| Esc                       | Close suggestions and leave insert mode             |
| `gd`                      | Definition                                          |
| `gy`                      | Type definition                                     |
| `gI`                      | Implementation                                      |
| `gr`, Space `r r`         | References with preview; jumps directly if only one |
| `K`                       | Hover type with syntax colors                       |
| `gK`                      | Call signature; also shown while typing arguments   |
| `]d` / `[d`               | Next / previous diagnostic                          |
| `gA`                      | Add line diagnostic to next message as comment      |
| `gO`, Space `s s`         | File symbols with preview                           |
| Space `s S`               | Project symbols, excluding unlisted files           |
| Space `x x`               | Current file errors and warnings                    |
| Space `c h`               | Incoming/outgoing calls; Tab switches direction     |
| Space `c R`               | Restart language server                             |
| Ctrl-O / Ctrl-I           | Back / forward through jumps across files           |

Esc closes hover and signatures. Call hierarchy skips unlisted files, and diagnostics cover only the current file.

Jump history lasts per project until reload. With Vim on, Ctrl-O and Ctrl-I also navigate pages elsewhere, including from composer normal mode, like H and L.

Other occurrences of the symbol under the cursor highlight after a pause. Space `u h` toggles inlay hints, off by default and the same on every device.

Alt-o or Ctrl-Space outside insert mode expands the selection; Alt-i or Backspace contracts it, using a running server or the syntax tree. Without Vim, use Alt-o and Alt-i.

## Symbol panel and breadcrumbs

Press Space `c s`, click the status-line button, or use the web app's palette to toggle the right-hand symbol tree. It starts closed and is omitted on phones. Opening it opens it on every device, while each device keeps its own width.

The panel tracks the cursor and refreshes after typing pauses or file switches. It makes no requests unless the panel or breadcrumbs are enabled, and opening it starts the server even in read-only mode. Press Ctrl+L to focus it from the editor, navigate with `j`, `k`, `h`, `l`, `gg`, `G`, filter with `/` or letters, press Enter to jump, and press Esc to return.

Breadcrumbs above the editor share the same server response and show no symbols in read-only mode until a server runs. Click a symbol crumb to jump or a directory crumb to reveal it in the tree. Turn breadcrumbs off for every device in Settings, Editor or the web app's palette.

## Rename, code actions and undo

These actions require editing on:

| Key         | Action                             |
| ----------- | ---------------------------------- |
| Space `c r` | Rename across project              |
| Space `c a` | Code actions, like missing imports |
| Space `c o` | Organize imports                   |
| Space `c u` | Undo latest cross-file change      |

Actions edit the open file in place and save changes to other files immediately via normal save checks, saving the open file too unless it already had unsaved edits. Unsaved edits in another affected file block the action.

Status-line Undo, or Space `c u`, works while the open file stays unchanged. It restores other files via revision checks, undoes the open file as one edit, and lists skipped files. Tree moves use [their own undo](/docs/using/code/#trash-undo-and-path-safety).

## Lint diagnostics

Visor runs `bun lint` for JS and TS after typing pauses, including unsaved edits, when the project has `[lint]` in `bunfig.toml`, `.oxlintrc.json`, or an ESLint config. Biome configs are ignored, and lint never runs in read-only mode.

Lint diagnostics share the TypeScript display with rule names and work with `]d`, `[d`, Space `x x`, and `gA`. `eslint.config.js` and lint plugins run in a minimal environment.

## Copilot suggestions

Copilot suggestions are on by default and show dim inline text after typing pauses, in insert mode with Vim on. Typed text goes to GitHub using an existing sign-in in `~/.config/github-copilot`.

The desktop app does not bundle the ~100 MB server. Download it during setup Tools or via **Download Copilot** in Settings, Editor. Visor fetches its pinned npm version, verifies its checksum, and installs it to `~/.config/visor/copilot-language-server`. **Remove** deletes it; turning suggestions off leaves it installed. Source checkouts use their own installed copy.

- Tab accepts the full suggestion unless the autocomplete menu is open.
- Alt+→ accepts the next word.
- Esc or cursor movement dismisses it.

Rebind the first two keys in Settings, Keyboard. Toggle suggestions for every device in Settings, Editor, or with **Toggle Copilot suggestions** in the web app's palette. Settings, Editor shows the Copilot and breadcrumbs switches only while **Edit files in Visor** is on. The status line notes sign-out. Copilot runs up to two directory processes on indexed files only, and page requests cannot alter its sign-in path or settings.

## Server lifetime and failures

With editing on, opening a file starts its server. With editing off, only navigation, hover, symbol search, or opening the symbol panel starts one.

Servers stop 1 minute after their last file closes or the page hides. Only one heavy server for TypeScript, Rust, Python, or Go runs at a time, yielding to another directory, window, or language. Up to three lightweight servers for JSON, CSS, and HTML run alongside it.

Crashed servers clear diagnostics and keys and explain why in **Language server status**. Three rapid exits trigger a 5-minute cooldown. Diagnostics refresh on edits, window focus or visibility changes, LSP refresh events, and directory file-watcher changes so agent edits and `git pull` updates appear.

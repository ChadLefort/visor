# Rust and GPUI

Exploration, 2026-11-08. Nothing here is built.

## Question

What would it take to rebuild Visor's whole desktop app natively in Rust with [GPUI](https://www.gpui.rs/), Zed's UI framework, so it is fast and light, and is it worth doing? [rune](https://github.com/anomalyco/rune) was named as a companion; it turns out to be a competing framework.

## What Visor is today

Visor is one TanStack Start app on Bun ([product contract](../north-star.md), [operations](https://visor.chadlefort.com/docs/), [monorepo](../monorepo.md)). Non-test TypeScript, by area:

| Area                                                          | Lines   |
| ------------------------------------------------------------- | ------- |
| Web UI (`apps/app/src/web`, `packages/ui`, `packages/editor`) | 108,000 |
| Server (`apps/app/src/server`, `apps/app/src/lib`)            | 61,000  |
| Shared schemas and rules (`packages/shared`)                  | 11,000  |
| `visor` CLI (OpenTUI)                                         | 33,000  |
| Desktop and browser extension                                 | 10,000  |

The web UI has about 45 feature folders and 515 component files on React Aria, TanStack Query and Router, CodeMirror with Visor's own Vim, Pierre and Shiki diffs, and ghostty-web terminals. The agent runtime is TypeScript: Pi Durable, pi-coding-agent, pi-ai and pi-mcp 1.5.0. The server uses Bun APIs in 60 files and `node:` modules in 143. The same web UI serves the desktop, the phone PWA, LAN and remote browsers and linked instances; the Chrome extension is web by nature.

The desktop app is Electrobun 2.0.6 with a Bun main process. The system webview (WKWebView, or WebKitGTK) draws the app; CEF draws only the inline browser pane, which agents drive over CDP ([`apps/app/electrobun.config.ts`](../../../apps/app/electrobun.config.ts)).

Measured memory: backend about 205 MB RSS, desktop main about 100 MB, CEF helpers about 70 MB, plus renderers. Recent work cut LCP by 34 to 65%, first-load JavaScript by 786 KB and `visor` start from 90 to 21 ms, guarded by [the bench](../testing.md#performance). The bench records JS heap per page, not process RSS.

## The existing GPUI spike

A separate local checkout, branch `gpui-diff-spike`, untracked `spikes/gpui-diff/`; it isn't published. It covered only the diff view: GPUI from a pinned Zed checkout (2026-10-31), compiled to WebAssembly, drawing Shiki tokens, against Pierre.

For 20,000 lines in Chrome on an M3, GPUI was ready in 150 ms at 60 fps. Pierre's plain `PatchDiff` took about 3.9 s at 44 fps, and Pierre in its `Virtualizer` about 2.2 s at 60 fps. GPUI used 48 MB (JS plus wasm) against Pierre's 167 MB of JS heap, but downloads 2.2 MB brotli against 117 KB.

It concluded that GPUI works but isn't worth replacing Pierre, whose real view is already virtualized. GPUI on the web has no selectable text, browser find or screen reader wiring, and one canvas per page. Zed's `editor`, `vim`, `multi_buffer` and `buffer_diff` crates are GPL-3.0, so MIT Visor can't reuse Zed's editor. For a native rebuild, that means GPUI renders fast, but every editor, review and Vim feature is Visor's to rebuild.

## GPUI and rune

- **GPUI** is Apache-2.0 and pre-1.0; its README warns of frequent breaking changes. crates.io's `gpui` is 0.2.2 from 2025-10-22, so current GPUI means a git dependency or Longbridge's `gpui-pre` snapshot (0.3.11, 2026-11-02). macOS uses Metal, Linux wgpu on Wayland or X11, Windows Direct3D 11. Web support merged 2026-02-26 and experimental iOS 2026-10-14, both unpublished. AccessKit landed 2026-05-27. gpui.rs has a hello world and two docs.
- **GPUI Kit** (`longbridge/gpui-kit`, formerly gpui-component) is 0.9.0 from 2026-11-02. It claims 75+ components, a Tree-sitter and LSP code editor, virtual lists and tables, Markdown and AccessKit. Its Wry webview is experimental and skips Wayland. It ships `gpui-shell`, a JavaScript runtime for GPUI.
- **Herdr app** (`herdrdev/herdr-app` 0.1.14), which the owner uses daily, is GPUI (`gpui-pre` 0.3.8, with patched copies) plus libghostty. Its window fronts a separate `herdr-core` process that keeps terminals running when the window closes. Mods are JavaScript run by `gpui-shell` 0.7.1 on Longbridge's QuickJS fork with LLRT modules. A mod is a class extending `View` that builds native GPUI elements through a fluent API (`h_flex().gap(3).bg(...)`): no webview, DOM or React. The `herdr` module gives mods settings, shared state, `exec` and overlays.
- **rune** (`anomalyco/rune`) is real: "Native UI framework", Rust, MIT, created 2026-10-22. It is not built on GPUI; its plan is to "start fresh and lift its best parts", citing whole-window redraws and re-entrant borrow panics. It targets desktop and the web on wgpu, is a pinned git dependency, and is two weeks old.
- **Others.** Tauri 2.12.5 keeps a web UI in the system webview with a Rust core, which Electrobun already does. Dioxus 0.7.10's native renderer Blitz is beta. Slint is 1.18.1, Iced 0.14.0.

## What a rebuild would take

As GPUI, the desktop would be one Rust process: native sidebar, conversations, Board, editor, diff and terminal views, a CEF browser pane, and a client for the Bun backend.

**The backend stays TypeScript.** Pi Durable owns persistence, recovery and scheduling; rewriting it would be the parallel system [AGENTS.md](../../../AGENTS.md) rules out. The GPUI app talks to the same daemon over its HTTP and stream APIs, as Herdr's window does to herdr-core.

**The web UI stays too.** The PWA, remote access, linked instances and the extension need it, so GPUI is a second UI kept in step with every feature from then on. That is about 108,000 lines ported, plus a Rust client for the Hono routes and streams, typed from the `zod/mini` schemas. React Aria, TanStack, CodeMirror, Pierre and the Vim layer don't carry over. Terminals are the easy part; Herdr shows libghostty in GPUI.

**The browser pane still needs Chromium**, since agents drive it over CDP.

**What Rust would fix:** the Bun main process (about 100 MB) and the WKWebView process would become one native process with GPU rendering. Not the backend's 205 MB, the 70 MB of CEF helpers, model latency or the phone.

**Risk:** GPUI is pre-1.0 and tied to Zed, usable versions are snapshots that Herdr patches, and rune is weeks old.

## Targeted options

A big-bang rewrite stalls feature work for months against a moving framework. Staged paths, all keeping the Bun backend as its own process:

1. **A GPUI shell hosting the web UI, replacing one view at a time.** Its webview is experimental and misses Wayland, where Electrobun's works today, and each native view exists twice because the PWA keeps the web one.
2. **Herdr's pattern: a GPUI shell with JavaScript views over the existing APIs.** Views are still rewritten from React into gpui-kit elements, but in JavaScript, possibly reusing `packages/shared` rules and Zod schemas. This is the cheapest route to native views if Visor goes native.
3. **Running Visor's server or Pi Durable inside the shell's QuickJS.** Not viable: the server needs Bun's SQLite, spawn and server APIs, Node modules and native libraries, QuickJS is far slower than JavaScriptCore, and work must survive the window closing. Herdr keeps its core out of the window too.

Smaller options:

- **Per-process memory.** Measure the installed app's processes (Bun main, WKWebView, CEF helpers and renderers, backend) idle, with a pane open, and after an hour. Then find what the Bun main process holds and whether CEF can start when a pane first opens.
- **Rust for a measured hot path.** Visor already loads Rust through `@ff-labs/fff-bun`. Repeat that where a profile points.
- **A GPUI diff or editor view.** The spike answered this: not while Pierre's virtualized view holds 60 fps.

## Recommendation

Not now. A full GPUI rebuild means a second UI for the life of the project, on a pre-1.0 framework, and leaves the backend, CEF and the phone as they are. Most measured memory sits outside the UI layer Rust would replace, and the web stack still responds to targeted work.

The smallest useful next step is the per-process memory measurement, then the CEF and main-process fixes it points to. If a native desktop is still wanted, time-box a spike on Herdr's pattern: a gpui-kit window showing the sidebar and one conversation stream read-only over the existing API, compared with today's desktop for RSS, startup and typing latency. Decide on a rebuild from those numbers.

## Sources

- GPUI: [crates.io](https://crates.io/crates/gpui) (0.2.2, 2025-10-22), [README](https://github.com/zed-industries/zed/blob/main/crates/gpui/README.md), [`gpui-pre`](https://crates.io/crates/gpui-pre) (0.3.11), [web #50228](https://github.com/zed-industries/zed/pull/50228), [iOS #63068](https://github.com/zed-industries/zed/pull/63068), [AccessKit #56065](https://github.com/zed-industries/zed/pull/56065), [awesome-gpui](https://github.com/zed-industries/awesome-gpui)
- [GPUI Kit](https://github.com/longbridge/gpui-kit) (0.9.0, 2026-11-02)
- [Herdr app](https://github.com/herdrdev/herdr-app) (`Cargo.toml`, `docs/mods.md`, read 2026-11-08) and the `gpui-kit.d.ts` type definitions from a local Herdr app install
- [rune](https://github.com/anomalyco/rune) (`PLAN.md`, read 2026-11-08)
- [Tauri 2](https://v2.tauri.app/blog/tauri-20/), [Blitz](https://github.com/DioxusLabs/blitz), [Slint](https://slint.dev/pricing), [Iced](https://crates.io/crates/iced), [Electrobun](https://github.com/blackboardsh/electrobun) (2.0.6)
- The spike's `README.md` in that checkout's `spikes/gpui-diff/`

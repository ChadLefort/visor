# Third-party notices

Visor is MIT licensed; see [LICENSE](LICENSE). Its downloads also carry other people's work under its own licences. Each download carries its own notices file with every licence text it needs; this file sums them up. Written by `bun run notices` from `bun.lock`, the installed packages and the sources each download is built from. Edit `tooling/notices`, not this file.

## Downloads

| Download | Notices | In the download | Components |
| --- | --- | --- | --- |
| the Visor desktop app for macOS and Linux | [apps/app/desktop/licenses/THIRD-PARTY-NOTICES.md](apps/app/desktop/licenses/THIRD-PARTY-NOTICES.md) | the app’s `licenses` directory | 647 |
| the Visor desktop app for Windows | [apps/app/desktop/windows/package/licenses/THIRD-PARTY-NOTICES.md](apps/app/desktop/windows/package/licenses/THIRD-PARTY-NOTICES.md) | the app’s `licenses` directory | 6 |
| Visor for the terminal, which also runs in VMs | [apps/app/desktop/terminal-package/licenses/THIRD-PARTY-NOTICES.md](apps/app/desktop/terminal-package/licenses/THIRD-PARTY-NOTICES.md) | the download’s `licenses` directory | 752 |
| the `visor` CLI | [apps/cli/src/licenses/THIRD-PARTY-NOTICES.md](apps/cli/src/licenses/THIRD-PARTY-NOTICES.md) | the binary, which prints it with `visor licenses` | 108 |
| the Visor browser extension | [apps/browser-extension/THIRD-PARTY-NOTICES.md](apps/browser-extension/THIRD-PARTY-NOTICES.md) | the extension’s directory | 25 |
| the Visor Frame Android app | [apps/frame/android/src/main/assets/THIRD-PARTY-NOTICES.md](apps/frame/android/src/main/assets/THIRD-PARTY-NOTICES.md) | the APK’s assets | 10 |
| the Visor apps for iPhone and Mac | [packages/apple/VisorUI/Licenses/THIRD-PARTY-NOTICES.md](packages/apple/VisorUI/Licenses/THIRD-PARTY-NOTICES.md) | the app, under Settings, Open-source notices | 10 |

## Licences across every download

| Licence | Components |
| --- | --- |
| MIT | 608 |
| Apache-2.0 | 88 |
| ISC | 48 |
| BSD-3-Clause | 29 |
| BlueOak-1.0.0 | 8 |
| MPL-2.0 | 5 |
| MIT AND LGPL-2.1-or-later | 3 |
| Unlicense | 3 |
| 0BSD | 2 |
| BSD-2-Clause | 2 |
| LGPL-3.0-or-later | 2 |
| MIT AND LGPL-2.0-only AND LGPL-2.1-only | 2 |
| OFL-1.1 | 2 |
| CC-BY-4.0 | 1 |
| CC0-1.0 | 1 |
| MIT AND Apache-2.0 AND CC-BY-4.0 AND OFL-1.1 | 1 |
| Python-2.0 | 1 |
| UNKNOWN | 1 |

## Needs attention

### Copyleft and weak copyleft (15)

- **@img/sharp-libvips-darwin-arm64 1.3.5**: LGPL-3.0-or-later: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download.
- **@img/sharp-libvips-linux-x64 1.3.5**: LGPL-3.0-or-later: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download.
- **@node-datachannel/darwin-arm64 0.33.6**: MPL-2.0: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL.
- **@node-datachannel/linux-x64-gnu 0.33.6**: MPL-2.0: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL.
- **@opentui/core-darwin-arm64 0.9.19**: MIT AND LGPL-2.1-or-later: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download.
- **@opentui/core-linux-arm64 0.9.19**: MIT AND LGPL-2.1-or-later: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download.
- **@opentui/core-linux-x64 0.9.19**: MIT AND LGPL-2.1-or-later: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download.
- **Bun 1.4.4**: Bun statically links JavaScriptCore (LGPL-2) and tinycc (LGPL-2.1). Bun publishes its WebKit fork and how to relink at https://github.com/oven-sh/webkit, which a binary download must point at.
- **Bun 1.5.0**: Bun statically links JavaScriptCore (LGPL-2) and tinycc (LGPL-2.1). Bun publishes its WebKit fork and how to relink at https://github.com/oven-sh/webkit, which a binary download must point at.
- **JetBrains Mono font**: OFL-1.1: the font stays under the OFL and may not be sold alone.
- **Roboto font**: OFL-1.1: the font stays under the OFL and may not be sold alone.
- **com.squareup.okhttp3:okhttp 4.12.1**: OkHttp carries Mozilla's Public Suffix List (publicsuffixes.gz) under MPL-2.0; it ships unmodified with its notice.
- **mediabunny 1.55.3**: MPL-2.0: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL.
- **node-datachannel 0.33.6**: MPL-2.0: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL.
- **web-push 4.0.0**: MPL-2.0: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL.

### No licence (1)

- **Working pets art**: The characters are other companies’ mascots and trademarks, shown as fan art with no licence from their owners and no affiliation with them. The Codex pet is OpenAI’s own artwork and isn’t covered by this repository’s MIT licence. Any of them will be removed at its owner’s request.

### Unusual licences or terms (3)

- **Brand marks art**: The Immich flower comes from immich-app/immich (design/immich-logo.svg), whose repository is AGPL-3.0; its logo's terms aren't stated. Trademarks need no licence text but aren't granted by CC0.
- **argparse 2.0.1**: Python-2.0 isn't one of the common permissive licences.
- **caniuse-lite 1.0.30001826**: CC-BY-4.0 isn't one of the common permissive licences.

### Licence text missing (32)

- **@aws-sdk/credential-provider-http 3.972.86**: the package ships no licence text.
- **@aws-sdk/credential-provider-login 3.972.92**: the package ships no licence text.
- **@aws-sdk/nested-clients 3.998.3**: the package ships no licence text.
- **@ff-labs/fff-bin-darwin-arm64 0.12.1**: the package ships no licence text.
- **@ff-labs/fff-bin-linux-arm64-gnu 0.12.1**: the package ships no licence text.
- **@ff-labs/fff-bin-linux-x64-gnu 0.12.1**: the package ships no licence text.
- **@ff-labs/fff-bun 0.12.1**: the package ships no licence text.
- **@img/sharp-libvips-darwin-arm64 1.3.5**: the package ships no licence text.
- **@img/sharp-libvips-linux-x64 1.3.5**: the package ships no licence text.
- **@node-datachannel/darwin-arm64 0.33.6**: the package ships no licence text.
- **@node-datachannel/linux-x64-gnu 0.33.6**: the package ships no licence text.
- **@oxc-parser/binding-darwin-arm64 0.152.0**: the package ships no licence text.
- **@oxc-parser/binding-linux-arm64-gnu 0.152.0**: the package ships no licence text.
- **@oxc-parser/binding-linux-x64-gnu 0.152.0**: the package ships no licence text.
- **@sapphire/async-queue 1.5.5**: the package ships no licence text.
- **@sapphire/snowflake 3.5.5**: the package ships no licence text.
- **@tanstack/markdown 1.2.3**: the package ships no licence text.
- **Chromium Embedded Framework 156.0.7**: Chromium's credits (hundreds of licences, some LGPL and MPL) aren't in the app; CEF builds them into chrome://credits, but the app doesn't carry them as a file.
- **Electrobun 2.0.6**: Electrobun's bspatch and zig-zstd helpers carry bsdiff (BSD-2-Clause) and Zstandard (BSD-3-Clause OR GPL-2.0); Electrobun's release ships no notices for them.
- **Electrobun 2.0.8**: Electrobun's bspatch and zig-zstd helpers carry bsdiff (BSD-2-Clause) and Zstandard (BSD-3-Clause OR GPL-2.0); Electrobun's release ships no notices for them.
- **agent-desktop 1.4.1**: agent-desktop's release archive carries only its binaries: the Rust crates compiled into it aren't listed.
- **client-only 0.0.1**: the package ships no licence text.
- **data-uri-to-buffer 4.0.1**: the package ships no licence text.
- **drizzle-orm 0.45.4**: the package ships no licence text.
- **http_ece 1.2.1**: the package ships no licence text.
- **isarray 1.0.0**: the package ships no licence text.
- **lru_map 0.4.1**: the package ships no licence text.
- **proxy-agent-negotiate 1.1.0**: the package ships no licence text.
- **react-compiler-runtime 1.0.0**: the package ships no licence text.
- **react-devtools-core 7.0.1**: the package ships no licence text.
- **standardwebhooks 1.1.1**: the package ships no licence text.
- **whisper.cpp and ggml 1.9.2**: whisper.cpp's release xcframework ships no licence text; the MIT text kept here carries the copyright line of whisper.cpp's repository.

## Fetched on use

The app downloads these on its owner’s machine the first time they’re used. No download ships them.

| What | Source | Licence | Note |
| --- | --- | --- | --- |
| GLaDOS voice (Piper) | https://github.com/dnhkng/GlaDOS/releases/download/0.1/glados.onnx | MIT | dnhkng/GlaDOS is MIT, but the voice is trained on Valve's Portal recordings of GLaDOS, which no licence covers. |
| HAL 9000 voice (Piper) | https://huggingface.co/campwill/HAL-9000-Piper-TTS/resolve/5ad905a1f42cb33364df9d3856491bca8738b9fa/hal.onnx | Apache-2.0 | The model card says Apache-2.0, but the voice is trained on audio from 2001: A Space Odyssey, which no licence covers. |

## Installed separately

Visor works with these when you have them. You install them yourself, and no download ships them.

| What | Source | Licence | Copyright | Used for |
| --- | --- | --- | --- | --- |
| devvm | https://github.com/devvmhq/devvm | MIT | Copyright (c) 2026 w3cj | Makes and runs the Linux VMs that Visor works in. |

# Third-party notices

Each download carries the licences of the third-party code in it, and the repository's [`THIRD-PARTY-NOTICES.md`](../../THIRD-PARTY-NOTICES.md) sums them up. `bun run notices` writes them all; `bun run notices:check`, part of `bun run check`, fails when one is stale, as does `tooling/notices/notices.test.ts`. Never edit a notices file by hand.

## Where they travel

| Download                     | Notices file                                                | In the download                                                 |
| ---------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------- |
| Desktop app, macOS and Linux | `apps/app/desktop/licenses/THIRD-PARTY-NOTICES.md`          | The app's `licenses` folder; `desktop/stage.ts` copies it there |
| `visor` CLI                  | `apps/cli/src/THIRD-PARTY-NOTICES.md`                       | Compiled into the binary; `visor licenses` prints it            |
| Browser extension            | `apps/browser-extension/THIRD-PARTY-NOTICES.md`             | The extension's folder; `build.ts` copies it there              |
| Frame's Android app          | `apps/frame/android/src/main/assets/THIRD-PARTY-NOTICES.md` | The APK's assets                                                |

The frame's web page ships inside the desktop app, so the desktop app's file covers it.

## How it knows what a download carries

| Path                            | Does                                                                                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tooling/notices/downloads.ts`  | Each download's entry files, which packages it copies whole and which platforms it builds for                                                                        |
| `tooling/notices/packages.ts`   | Follows every import from the entries through the repository and into each package, as a bundler would, and the whole copies' dependencies, as the stage copies them |
| `tooling/notices/licenses.ts`   | Reads each package's `license`, its licence and NOTICE files (and those under `vendor/`) and copyright lines, and flags what needs a decision                        |
| `tooling/notices/components.ts` | What has no lockfile: Bun, Electrobun and CEF, agent-desktop, fonts, skills, art and the Android libraries, each checked against the file that pins its version      |
| `tooling/notices/texts/`        | Licence texts kept from upstream, as their sources say                                                                                                               |

The import walk can list a package a bundler tree-shakes away, so the files can list a little more than ships. It can't follow an import whose name is computed, which is how packages load their native builds, so every reached package's platform-only optional dependencies are added too. Another platform's native build (Linux's on a Mac) isn't installed, so its version comes from `bun.lock` and its licence from the installed build of the same release, and its row says which platform it's for. The generator fails when `node_modules` doesn't match `bun.lock`, when Electrobun's version or the Android app's dependencies change without `components.ts` following, or when a font licence it doesn't know appears.

## When something changes

- A new or updated npm dependency needs only `bun run notices` and the files it writes.
- A new Electrobun release: check the CEF version it bundles and update `ELECTROBUN` in `components.ts`.
- A new Android dependency: add it to `ANDROID` in `components.ts`, with what its POM pulls in.
- A package that ships no licence text gets a "Licence text missing" flag. Keep its upstream text in `texts/` and give it as the package's fallback in `downloads.ts`, as Pi's is.
- Anything in "Needs attention" in the root file is a decision for the owner, not something to silence in the generator.

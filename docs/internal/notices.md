# Third-party notices

Every deliverable ships with its third-party licenses, summarized at [`THIRD-PARTY-NOTICES.md`](../../THIRD-PARTY-NOTICES.md). Run `bun run notices` to regenerate all notice files; `bun run notices:check` (in `bun run check`) and `tooling/notices/notices.test.ts` fail when any file is stale. Never edit notice files by hand.

## Where they travel

| Download                           | Notices file                                                        | Bundled location                                                  |
| ---------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Desktop app (macOS and Linux)      | `apps/app/desktop/licenses/THIRD-PARTY-NOTICES.md`                  | App `licenses/` directory (copied by `desktop/stage.ts`)          |
| Windows app                        | `apps/app/desktop/windows/package/licenses/THIRD-PARTY-NOTICES.md`  | App `licenses/` directory (copied by Electrobun)                  |
| `visor` CLI                        | `apps/cli/src/licenses/THIRD-PARTY-NOTICES.md`                      | Embedded in binary (`visor licenses`)                             |
| Browser extension                  | `apps/browser-extension/THIRD-PARTY-NOTICES.md`                     | Extension directory (copied by `packaging/extension.ts`)          |
| Frame Android app                  | `apps/frame/android/src/main/assets/THIRD-PARTY-NOTICES.md`         | APK assets                                                        |
| Visor for the terminal, and in VMs | `apps/app/desktop/terminal-package/licenses/THIRD-PARTY-NOTICES.md` | `licenses/` in the archive (copied by `terminal-package/pack.ts`) |
| iPhone and Mac apps                | `packages/apple/VisorUI/Licenses/THIRD-PARTY-NOTICES.md`            | Shown in the app under Settings, **Open-source notices**          |

The desktop app's notice file also covers the wall frame web page shipped inside it.

## How it knows what a download carries

| Path                            | Role                                                                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `tooling/notices/downloads.ts`  | Entrypoints, whole-copied packages, and target platforms per deliverable                                                                |
| `tooling/notices/packages.ts`   | Walks imports from entrypoints and whole-copied package dependencies                                                                    |
| `tooling/notices/licenses.ts`   | Reads package `license`, LICENSE/NOTICE files (including `vendor/`), and copyright lines; flags items needing review                    |
| `tooling/notices/components.ts` | Non-lockfile components (Bun, Electrobun/CEF, agent-desktop, fonts, skills, art, Android and Apple libs) validated against version pins |
| `tooling/notices/texts/`        | Vendored upstream license texts                                                                                                         |

The static import walk may include tree-shaken packages. Computed dynamic imports (used by native bindings) can't be traced statically, so the generator also includes platform-specific optional dependencies for every reached package. It reads uninstalled platform versions from `bun.lock`, and licenses from the matching installed release.

Generation fails if `node_modules` drifts from `bun.lock`, if Electrobun or Android dependency versions change without updating `components.ts`, or if an unrecognized font license appears.

## When something changes

- **Added or updated npm dependency.** Run `bun run notices` and commit the updated files. Bun picks only versions that have been out for 3 days (`minimumReleaseAge` in the root `bunfig.toml`).
- **New Electrobun release.** Check its bundled CEF version and update `ELECTROBUN` in `components.ts`. For the Windows app, also update the WebView2 loader and Bun versions in `ELECTROBUN_WINDOWS`.
- **New CEF for the Mac app.** Update `tooling/ios/cef-pin.ts` with the version, build and SHA-256.
- **New Android dependency.** Add it and its POM transitive deps to `ANDROID` in `components.ts`.
- **New or updated Apple library.** Add a new one to `iosLibraries` in `components.ts`. The versions of CEF, Ghostty, whisper.cpp and Sentry come from their pins, so after an update only run `bun run notices`.
- **New tool that users install themselves.** Add it to `INSTALLED_SEPARATELY` in `components.ts`, which the root file lists apart from the downloads.
- **Missing license text.** When flagged "Licence text missing", save the upstream text in `texts/` and wire it as a fallback in `downloads.ts` (like Pi).
- **Needs attention.** Leave items in the root file's "Needs attention" section for owner review rather than silencing them.

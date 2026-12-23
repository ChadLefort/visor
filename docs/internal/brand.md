# @visor/brand

Brand assets under `packages/brand/` cover the mascot, its colors and wordmark, and all generated icons, banners, and logos.

## Where things are

| Path                                          | Contents                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------- |
| `src/mascot-mark.ts`                          | 64x64 pixel grid, per-tone run paths, and steel colors                                  |
| `src/mascot.ts`                               | Sizes, accent glow, movable parts (body, lens, pupil, glint), and grid sampling         |
| `src/intro.ts`                                | Launch intro and loader scan shared by the app and CLI                                  |
| `src/palette.ts`                              | Brand colors (launch background, banner ink); theme tokens stay in `ui`                 |
| `src/wordmark.ts`                             | Wordmark, terminal spelling, and tagline                                                |
| `src/svg.ts`                                  | SVG paths, bare mark, and favicon tile                                                  |
| `src/dither/`                                 | The dithered Sentinel, its glow, and the dot patterns every dithered picture uses       |
| `src/image.node.ts`                           | PNG renderers for app, web, extension, Home Assistant icons, launch images, and iconset |
| `src/templates/`                              | Banner, site share card, video thumbnails, design system cover, and DMG background      |
| `media/tour-thumbnail.jpg`                    | Tour thumbnail used by README and site                                                  |
| `media/intro-thumbnail.jpg`                   | "Why I built Visor" thumbnail for README and site, around the photo in `src/templates/` |
| `packages/brand/tooling/assets.ts`            | Manifest of every committed brand file and how it is built                              |
| `packages/brand/tooling/build.ts`, `check.ts` | Entrypoints for `bun run brand:build` and `bun run brand:check`                         |
| `renders.json`                                | Input and output hashes for each rendered raster                                        |

`MascotMark` lives in `@visor/ui` because it uses theme tokens, and loader CSS animates its pupil. Its accent glow is `MASCOT_GLOW` in `src/mascot.ts`, which the app, the desktop launch page and, through the iOS contract, the iPhone app draw. The CLI draws the mascot in half blocks in `packages/cli-shared/src/theme/logo.ts`. Both read pixels from this package.

## Changing the mark

`src/mascot-mark.ts` holds the pixel source. Edit the mark there and regenerate one path per tone in painting order, then run `bun run brand:build` and commit the outputs. The app, site, extension, and CLI read the pixels at runtime or build time.

## Adding an asset

Add a row to `packages/brand/tooling/assets.ts`:

- `contents` for code-generated files (SVG strings or PNGs from `image.node.ts`).
- `shot` for rasters captured from an HTML template with its loaded URLs. Templates use JetBrains Mono from `@visor/ui`.

Run `bun run brand:build` and commit both the output and `renders.json`. If the formatter reaches the output path, ignore it under `[fmt]` in `bunfig.toml` so formatting and the check agree.

## Build and check

`bun run brand:build` generates every file in `packages/brand/tooling/assets.ts`. It renders rasters in Playwright's pinned Chromium and records hashes of each raster's inputs (HTML, size, loaded files) and output image in `renders.json`. Unchanged rasters are skipped to avoid cross-machine Chromium pixel churn; pass `--force` to redraw all.

`bun run brand:check` (run by `bun run check`) verifies code-generated files byte-for-byte, except PNGs, which it compares by their decoded image data because Bun's deflate output changes between releases. For rasters, it verifies that current input hashes and committed image hashes match `renders.json` without redrawing. Editing a template, font, frame, or raster fails the check until you re-run `bun run brand:build`.

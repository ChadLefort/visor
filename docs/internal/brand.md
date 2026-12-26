# @visor/brand

Brand assets under `packages/brand/` cover the mascot, its colors and wordmark, and all generated icons, banners, and logos.

## Where things are

| Path                                             | Contents                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `src/mascot-mark.ts`                             | The Sentinel drawn 56 dots across, as one path per tone, and its fixed colors                        |
| `src/mascot.ts`                                  | Sizes, accent glow, movable parts (body, lens, pupil, glint), and grid sampling                      |
| `src/intro.ts`                                   | Launch intro and loader scan shared by the app and CLI                                               |
| `src/palette.ts`                                 | The launch background; theme tokens stay in `ui`                                                     |
| `src/wordmark.ts`                                | Wordmark and its terminal spelling                                                                   |
| `src/svg.ts`                                     | SVG paths, bare mark, and favicon tile                                                               |
| `src/dither/`                                    | The dithered Sentinel, its glow, and the dot patterns every dithered picture uses                    |
| `src/mascot-life/`, `src/talk-eye/`              | How the mascot blinks and glances, and its eye in a voice conversation                               |
| `src/loading-ring/`                              | Geometry of the loading ring the web and Apple apps draw                                             |
| `src/icon/`                                      | The dots of every app icon: the mark on a dark tile with a few loose dots around it                  |
| `src/image.node.ts`                              | PNG renderers for app, web, extension, Home Assistant icons, launch images, and iconset              |
| `src/templates/`                                 | Banner, site share card, video thumbnails, design system cover, DMG background, and App Store header |
| `media/tour-thumbnail.jpg`                       | Tour thumbnail for README and YouTube                                                                |
| `media/intro-thumbnail.jpg`                      | "Why I built Visor" thumbnail for README and YouTube                                                 |
| `apps/site/src/media/thumbs/`                    | Both thumbnails in every built-in theme, for the site                                                |
| `packages/brand/tooling/assets.ts`               | Manifest of every committed brand file and how it is built                                           |
| `packages/brand/tooling/build.ts`, `check.ts`    | Entrypoints for `bun run brand:build` and `bun run brand:check`                                      |
| `packages/brand/tooling/portrait.ts`             | Draws the speaker of "Why I built Visor" in the mascot's dots                                        |
| `media/app-store/`, `media/app-store-header.png` | iPhone screenshots and the header for the App Store listing                                          |
| `renders.json`                                   | Input and output hashes for each rendered raster                                                     |

`MascotMark` lives in `@visor/ui` because it uses theme tokens, and loader CSS animates its pupil. Its accent glow is `MASCOT_GLOW` in `src/mascot.ts`, which the app, the desktop launch page and, through the iOS contract, the iPhone app draw. The CLI draws its eye in `packages/cli-shared/src/mascot/`. Terminals that show images through the Kitty protocol or Sixel get a picture, the mark on the start page and loaders and the big eye in setup. The rest, and tmux, get the big eye in braille dots. Both read their dots from this package.

## Changing the mark

`eyeAt` in `src/dither/eye.ts` is the only drawing of the Sentinel. The big animated eye asks it for every dot, and `src/mascot-mark.ts` asks it for 56 across to make the small mark, so no path is stored. After changing it, run `bun run brand:build`, `bun run ios:contract` and `bun run ios:icons`, and commit the outputs. The app, site, extension and CLI draw the mark at runtime or build time.

## Changing the speaker's photo

The photo itself isn't in the repository. Run `bun run brand:portrait <photo>` with a square cutout (it needs ImageMagick) and then `bun run brand:build`. The portrait stores which ink each dot takes, and the thumbnail template gives the inks each theme's colors.

## Adding an asset

Add a row to `packages/brand/tooling/assets.ts`:

- `contents` for code-generated files (SVG strings or PNGs from `image.node.ts`).
- `shot` for rasters captured from an HTML template with its loaded URLs. Templates use JetBrains Mono from `@visor/ui`.

Run `bun run brand:build` and commit both the output and `renders.json`. If the formatter reaches the output path, ignore it under `[fmt]` in `bunfig.toml` so formatting and the check agree.

## Build and check

`bun run brand:build` generates every file in `packages/brand/tooling/assets.ts`. It renders rasters in Playwright's pinned Chromium and records hashes of each raster's inputs (HTML, size, loaded files) and output image in `renders.json`. Unchanged rasters are skipped to avoid cross-machine Chromium pixel churn; pass `--force` to redraw all.

`bun run brand:check` (run by `bun run check`) verifies code-generated files byte-for-byte, except PNGs, which it compares by their decoded image data because Bun's deflate output changes between releases. For rasters, it verifies that current input hashes and committed image hashes match `renders.json` without redrawing. Editing a template, font, frame, or raster fails the check until you re-run `bun run brand:build`.

# @visor/brand

Visor's brand, for contributors: Sentinel, its colours and wordmark, and every icon, banner and logo drawn from them. Paths are under `packages/brand/`.

## Where things are

| Path                           | Holds                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `src/sentinel-mark.ts`         | The mark's pixels in a 64 by 64 grid, a path of runs per tone, and its steel colours                                  |
| `src/sentinel.ts`              | Sizes, the parts that move apart (body, lens, pupil, glint), the grid and sampling it                                 |
| `src/intro.ts`                 | The launch intro and the loader's scan, which the app and the CLI both play                                           |
| `src/palette.ts`               | The brand's own colours: the launch surface and the banner's ink. Theme tokens stay in `ui`                           |
| `src/wordmark.ts`              | The wordmark, its terminal spelling and the tagline                                                                   |
| `src/svg.ts`                   | The mark as SVG: its paths, the bare mark and the favicon tile                                                        |
| `src/image.node.ts`            | The mark as PNG: app, web app, extension and Home Assistant icons, launch images, the iconset                         |
| `src/templates/`               | The banner, the site's share card, the tour thumbnail, the design system's cover, DMG background and the tour's frame |
| `media/tour-thumbnail.jpg`     | The tour thumbnail, which the README and the site both use                                                            |
| `media/intro-thumbnail.jpg`    | The "Why I built Visor" thumbnail, which the README and the site both use. A finished picture, not drawn by the build |
| `tooling/assets.ts`            | Every committed brand file and how it's made                                                                          |
| `tooling/build.ts`, `check.ts` | `bun run brand:build` and `bun run brand:check`                                                                       |
| `renders.json`                 | What each raster was rendered from, for the check                                                                     |

The React mark is `SentinelMark` in `@visor/ui`, not here: it paints in the theme's tokens, its accent glow lives in `ui`'s `components.css`, and the loader's CSS moves its pupil. The CLI draws it in half blocks in `packages/cli-shared/src/theme/logo.ts`. Both read the pixels from here.

## Changing the mark

The pixels in `src/sentinel-mark.ts` were generated once from the owner's pixel reference, so change the mark there and regenerate the paths, keeping one path per tone in painting order. Then run `bun run brand:build`, which redraws every committed file from the new pixels, and commit what it writes. The app, the site, the extension and the CLI draw from the pixels at runtime or build time.

## Adding an asset

Draw it from the sources here, then add a row to `packages/brand/tooling/assets.ts`:

- `contents` for a file code writes directly, like an SVG string or a PNG from `image.node.ts`.
- `shot` for a raster photographed from an HTML template, with the files the template loads by URL. Templates set words in the app's JetBrains Mono, from `@visor/ui`'s fonts.

Run `bun run brand:build` and commit the file and `renders.json`. A file written somewhere a formatter reaches needs an ignore in `bunfig.toml`'s `[fmt]`, or the formatter and the check disagree.

## Build and check

`bun run brand:build` writes every file in `packages/brand/tooling/assets.ts` into place. It renders rasters in Playwright's own Chromium, which is pinned with Playwright, and records a hash of each one's inputs (its HTML, size and every file it loads) and of the image it wrote in `renders.json`. A raster whose inputs haven't changed is left alone, so another machine's Chromium never churns its pixels; `--force` redraws them all.

`bun run brand:check`, part of `bun run check`, fails when a committed file differs from what the build would write. Files written from code must match byte for byte. Chromium's pixels differ a little between machines, so rasters aren't redrawn to check them: one is current while the hash of its inputs and the hash of the committed image both match `renders.json`. Editing a template, a font or the tour's frame, or a raster by hand, fails the check until `bun run brand:build` runs again.

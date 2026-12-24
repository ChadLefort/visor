# Visor Frame

Web dashboard served by Visor at `/frame/` for wall photo frames and browsers. It crossfades an album behind time, weather, upcoming items, and alerts, dims to a night clock, opens its tabs on tap (Today, Calendar, Home, and Weather by default), and shows the mascot during Home Assistant voice phases.

The wall frame runs the native Android app in `android/` against the same stream. Its **Use web version** menu toggle loads this page inside a WebView.

## Run, build and test

From the repository root:

```sh
bun run frame:build      # apps/frame/dist, which Visor serves at /frame/
bun run frame:dev        # rebuilds on change and serves it on a fixture Visor, see below
bun run frame:typecheck
bun test apps/frame/
bun run test:browser apps/frame/
bun run frame:test:kotlin            # the Android app's JVM tests; skipped without a JDK and the Android SDK
bun run --cwd apps/frame build:apk   # the native Android app, built with Gradle on a machine with the Android SDK, see android/
```

`frame:dev` serves fake `/api/frame/*` routes with fixture data and triggers a sample voice exchange every 45 seconds. Open the printed URL at 1280x800; it self-pairs via the URL fragment and never contacts Visor, Home Assistant, or Immich.

Run `bun apps/frame/build/bundle.ts` to build and print each asset's gzipped size.

## The frame's limits

The page targets Android System WebView 106 on a 1 GB ARM board at 1280x800 (DPR 1, touch only).

- **Compatibility and bundle budgets.** Scripts target `chrome106` and CSS targets `chrome61` (preventing 4- and 8-digit hex output). `build/bundle.test.ts` fails on unsupported CSS (`color-mix()`, `oklch()`, `:has()`, nesting, `dvh`, `backdrop-filter`, short/alpha hex) and caps the gzipped JS and CSS the page loads first at 100 KB and 5 KB; lazy chunks and their stylesheets are reported, not capped. Optional card backdrop blur is set inline only when enabled in Settings.
- **Idle cost and performance.** Nothing loops while idle; photos crossfade on two stacked images outside React, the clock updates once per minute, and only the mascot animates continuously during voice phases (`src/performance.browser.ts`). `bun run bench --only frame` measures under 6x CPU slowdown with budgets of 2.5 s for first idle paint, 100 ms for tab tap, and 200 ms for long tasks.
- **Memory.** At most two photos stay decoded in memory, only during crossfades.
- **Unattended recovery.** The page retains the last good data with an age indicator, reconnects SSE with backoff, times out every request, and reloads at 3 AM (retrying every five minutes if Visor is down) or after a failed chunk load.
- **Kiosk constraints.** No `alert()`, pop-ups, external links, CDNs, or remote fonts. Two-finger hold is reserved for the kiosk owner menu.

## Where it fits

`@visor/frame` is a private workspace app built with React and the React Compiler. It may use only `@visor/shared`, `@visor/frame-shared`, `@visor/brand`, and `@visor/design-system`, plus `@visor/testing` in tests (enforced by `tooling/lint/package-boundaries.ts`), avoiding React Aria and `@visor/ui` because their CSS uses `color-mix()`.

- **Icons.** Schema and theme code import lightweight icon-name (`@visor/frame-shared/icons/icon-names`) and weather-color (`@visor/frame-shared/weather/colors`) modules so glyph paths load lazily with the dashboard. Run `bun run --cwd apps/frame icons` to regenerate the Lucide glyph tables (`src/ui/glyphs.ts`, and `icons/icons.ts`, `icons/icon-names.ts` and `weather/glyphs.ts` in `packages/frame-shared/src`); `tooling/frame-icons/frame-icon-files.test.ts` checks for drift.
- **Themes and fonts.** `build/tokens.ts` emits One Dark CSS variables from `packages/design-system/tokens.json`; live stream `theme` updates replace `:root` variables (`src/theme/`, `src/theme/derived.ts`). `build/fonts.ts` subsets Roboto and JetBrains Mono into `src/assets/fonts/`; rerun `bun run --cwd apps/frame fonts` (requires `uvx`) when app fonts change.
- **Data store.** `src/data/` owns the store, SSE stream, pairing, and actions, updating only components subscribed to changed sections.
- **Grid and cards.** Stream `layout` updates arrange each tab and idle overlay on a 16x10 grid of 80 px cells with the header in row 0 (`src/cards/ScreenGrid.tsx`, `src/idle/Widgets.tsx`). Cards adapt to their grid size via `@visor/frame-shared/layout/cards` (thermostat number/row/dial, light brightness bar, sensor day graph from `history`).
- **Scaling and layout verification.** `build/scale.ts` converts CSS pixel lengths into `calc(<n>px * var(--scale))` (keeping hairlines, `rem`, and >=16 px body text intact), while cards size internals with `cq` units, `clamp()`, `dialPlan`, and `nowLook`. `src/cards/contact.browser.ts` renders every card kind from 3x2 to 16x9 and fails on overflow, overlap, clipping (except names), or tap targets under 48 px.
- **Browser stage and quick controls.** Browsers scale the 1280x800 stage to fit (`src/stage.ts`), prompting for Visor sign-in (or pairing in kiosk mode). Quick controls (`src/quick/`, a lazy chunk with its own stylesheet) manage day/night brightness (`POST /api/frame/brightness`, rendered as an up-to-80% black overlay in `src/ui/Dim.tsx`), Stay awake, night clock, photo source/order (`/api/frame/photo-source`), pause, and reload.
- **Photo playback.** Photos fill the screen only when cropping stays within 10%, otherwise they fit whole; consecutive portraits share a slide (`src/idle/sequence.ts`), and horizontal swipes navigate slides.

## Docs

The wire contract lives in `packages/frame-shared/src/wire/frame.ts`. Pairing, albums, entities, and night hours are configured in Visor's Settings, Frame.

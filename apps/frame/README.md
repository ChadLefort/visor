# Visor Frame

The page a wall photo frame shows from Visor at `/frame/`: the album crossfading with the time, weather, what's next and what needs you over it; a dim clock at night; on a tap, the Today, Home and Weather tabs; and Sentinel while a Home Assistant voice satellite listens, thinks and speaks. The frame itself runs the native Android app in `android/`, which shows the same screens from the same stream; its owner menu's Use web version switch loads this page in a WebView instead. Any browser can open this page too.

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

`frame:dev` serves the page with fake `/api/frame/*` routes and fixture sections, and plays a voice exchange every 45 seconds. Open the address it prints at 1280 by 800; it pairs itself through the fragment. It never reaches Visor, Home Assistant or Immich.

`bun apps/frame/build/bundle.ts` builds and prints each asset's gzipped size.

## The frame's limits

It runs in Android System WebView 106 on a 1 GB board with slow ARM cores, at 1280 by 800 and DPR 1, touch only. So:

- Scripts target `chrome106` and styles `chrome61`, which keeps the minifier from writing 4 and 8-digit hex. `build/bundle.test.ts` fails the build on CSS the frame rejects (`color-mix()`, `oklch()`, `:has()`, nesting, `dvh`, `backdrop-filter`, short or alpha hex) and on functions newer than Chrome 106 that no bundler adds, and holds initial JS to 100 KB and CSS to 15 KB, gzipped. The one blur is the owner's, behind the idle cards: set inline on each card, only when they chose one in Settings.
- Nothing loops while idle. Photos crossfade on two stacked images outside React, the clock repaints once a minute, and the only infinite animations are Sentinel's, during a voice phase. `src/performance.browser.ts` checks this. `bun run bench --only frame` times the first idle paint, a tap to Today, long tasks and idle updates on a CPU slowed six times, with budgets for the paint (2.5 s), the tap (100 ms) and long tasks (200 ms).
- At most two photos are decoded, and only during a crossfade.
- The page survives alone: it keeps the last good data and says how old it is, reconnects the stream with backoff, gives every request a timeout, and reloads at 3 AM once Visor serves the page (every five minutes until it does). A chunk that failed to load brings a reload the same way, since Chrome won't fetch a failed module again.
- No `alert()`, pop-ups, external links, CDNs or fonts from elsewhere. Two fingers held still open the kiosk's menu, so the page never uses that gesture.

## Where it fits

A private workspace app, `@visor/frame`. It imports the wire contract from `@visor/shared/frame`, Sentinel's pixels from `@visor/brand` and tokens from `@visor/design-system`, nothing else of Visor's: `tooling/package-boundaries.ts` enforces it. React with the React Compiler, no React Aria or `@visor/ui`, whose CSS uses `color-mix()`.

- The stream's schemas need only the owner icons' names (`@visor/shared/frame-icon-names`) and the theme only the weather's colors (`frame-weather-colors`), each a small module of its own, so the icons' shapes and the weather's backdrops load later with the dashboard. The frame's own icons, the weather's and the owner's are Lucide's, written by `bun run --cwd apps/frame icons` from the repository's `lucide-react` into `@visor/shared` (`frame-glyphs`, `frame-weather-glyphs`, `frame-icons`), which both frames draw; `tooling/frame-icons.test.ts` fails when they drift.
- `build/tokens.ts` makes One Dark's custom properties from `packages/design-system/tokens.json` at build time; the stream's `theme` section replaces them live, in one write on `:root` (`src/theme/`). `src/theme/derived.ts` works out the frame's own grounds over photos, dialog tint, Sentinel's glow and the night text from any theme.
- `build/fonts.ts` cuts the app's Roboto and JetBrains Mono to Latin and the weights the frame uses. Its output in `src/assets/fonts/` is checked in; rerun it with `bun run --cwd apps/frame fonts` (it needs `uvx`) when the app's fonts change.
- `src/data/` holds the store, the stream, pairing and the actions. Each section re-renders only what reads it.
- The stream's `layout` section, from Settings, Frame, arranges the screens live. Each tab is a 16 by 10 grid of 80 px cells with the header in row 0 (`src/cards/ScreenGrid.tsx`), the idle cards sit on the same grid over the photos (`src/idle/Widgets.tsx`, which loads with the dashboard's code, at once, while the photos show first), drawing what their size allows as the tab cards do, on panels at the owner's opacity and blur, and each card draws what its size allows (`@visor/shared/frame-cards`, which Settings and the native frame follow too): a thermostat is a number, a row with its steps or the dial; a light grows its brightness bar; a sensor its last day from the `history` section. The scale multiplies sizes rather than zooming: `build/scale.ts` turns each length in the frame's stylesheets into `calc(<n>px * var(--scale))` at build time, keeping hairlines whole and text at 16 px or more (a length in `rem` stays as it is). Each card is a size container: within a variant its numbers, graphs and text size from the card in `cq` units with `clamp()`, the dial and weather now from the card's cells in JS (`dialPlan`, `nowLook`). `src/cards/contact.browser.ts` draws every kind from 3 by 2 to 16 by 9 and fails on anything outside its card, overlapping, cut short (names may be) or under 48 px to tap.
- In a browser of any size the 1280 by 800 stage scales whole into the window (`src/stage.ts`). Without the owner's session it offers Sign in to Visor; a frame's kiosk asks to be paired instead.
- The header's Quick controls button opens a sheet over the tab (`src/quick/`, its own chunk, styled inline as the CSS is at its budget): the brightness by day and at night, which every frame follows (`POST /api/frame/brightness`), Stay awake for an hour, the night clock now, the photos' source and order (`/api/frame/photo-source`), a pause this frame remembers, and where it's connected with Reload. The page can't set the backlight, so the brightness is black over the whole page (`src/ui/Dim.tsx`), at most 80% opaque.
- Photos cover the screen only when that crops at most a tenth, else show whole; two portraits in a row share a slide. The album plays in its order, shuffled or at random (`src/idle/sequence.ts`), and a sideways swipe changes photo.

## Docs

The frame's contract is `packages/shared/src/frame.ts`. Pairing a frame and choosing its album, entities and night hours are in Visor's Settings, Frame.

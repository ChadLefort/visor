# Logos

Sentinel identifies the agent and the app: a 64 by 64 pixel steel sphere with one eye that glows in the theme's accent. Its pixels live in `packages/brand/src/sentinel-mark.ts`; `bun run brand:build` draws these files from them, so never redraw them by hand.

- `sentinel-mark.svg`: the bare mark with One Dark's teal eye. Its steel reads on dark and light grounds.
- `sentinel-icon.svg`: the favicon and the browser extension's icon, the mark on a `panel` (#282c34) tile with a 12 in 64 corner.

In the app, draw the mark with `SentinelMark` (`packages/ui/src/SentinelMark.tsx`), whose eye takes `var(--accent)`. Keep its pixels square: draw it at a multiple of 32 CSS pixels where it has to stay sharp, and never stretch it. The app icon, the web app's icons and the iPhone's launch images are drawn from the same pixels by `packages/brand/src/image.node.ts`.

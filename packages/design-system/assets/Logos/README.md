# Logos

The mascot identifies the agent and the app: a 64 by 64 pixel steel sphere with one eye that glows in the theme's accent. Its pixels live in `packages/brand/src/mascot-mark.ts`; `bun run brand:build` draws these files from them, so never redraw them by hand.

- `mascot-mark.svg`: the bare mark with One Dark's teal eye. Its steel reads on dark and light grounds.
- `mascot-icon.svg`: the favicon, the mark on a `panel` (#282c34) tile with a 12 in 64 corner. The browser extension's PNG icons are drawn from the same pixels when it builds.

In the app, draw the mark with `MascotMark` (`packages/ui/src/marks/MascotMark.tsx`), whose eye takes `var(--accent)`. Keep its pixels square: draw it at a multiple of 32 CSS pixels where it has to stay sharp, and never stretch it. The app icon, the web app's icons and the iPhone's launch images are drawn from the same pixels by `packages/brand/src/image.node.ts`.

Where the mascot is a character rather than a badge (Home's greeting, loading, sign-in, empty chats and voice), draw it with `LiveMascot`, or `MascotHero` on Home, as the Mac app does: it blinks, glances and takes a state (`idle`, `listening`, `thinking`, `speaking`, `error`). Their timings live in `packages/brand/src/mascot-life/mascot-life.ts`. Avatars, the sidebar and icons stay still.

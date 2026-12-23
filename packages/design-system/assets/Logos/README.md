# Logos

The Sentinel identifies the agent and the app: a white sphere drawn in dithered dots, with one eye that glows in the theme's accent. `packages/brand/src/dither/eye.ts` is its only drawing and `packages/brand/src/mascot-mark.ts` is that drawing 56 dots across. `bun run brand:build` makes these files from it, so never redraw them by hand.

- `mascot-mark.svg`: the bare mark with One Dark's teal eye. Its dark disc keeps it readable on light grounds.
- `mascot-icon.svg`: the favicon, the mark on a `bg` (#1b1f24) tile with a 12 in 64 corner. The browser extension's PNG icons are drawn from the same dots when it builds.

In the app, draw the mark with `MascotMark` (`packages/ui/src/marks/MascotMark.tsx`), whose eye takes `var(--accent)`. Never stretch it. The app icon, the web app's icons and the iPhone's launch images are drawn from the same dots by `packages/brand/src/image.node.ts`.

Where the mascot is a character rather than a badge (loading, sign-in, empty chats and voice), draw it with `LiveMascot`: it blinks, glances and takes a state (`idle`, `listening`, `thinking`, `speaking`, `error`). Home's greeting draws a larger one with `MascotHero`, in the same dots as the Mac app's Home. Their timings live in `packages/brand/src/mascot-life/mascot-life.ts`. Avatars, the sidebar and icons stay still.

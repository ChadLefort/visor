# LoadingRing

Storybook: [`packages/ui/src/feedback/LoadingRing.stories.tsx`](../../../../packages/ui/src/feedback/LoadingRing.stories.tsx) (`bun run storybook`).

Work of unknown length: a running status, a pending action, a file still uploading. The iPhone and Mac apps draw the same ring from the same numbers.

**Use it** as `LoadingRing` from `packages/ui/src/feedback/LoadingRing.tsx`, in place of an icon at the icon's size. Its geometry and timing live in `packages/brand/src/loading-ring/loading-ring.ts`.

- A faint track (20% of the tint) under a quarter-turn arc with round caps that turns every 0.9 seconds, in `teal`. On a primary button it takes `on-accent`; a GitHub check keeps GitHub's yellow.
- From 12px up the mascot's lens sits in the middle: its `void` with a thin grey rim at 54% of the diameter, holding a `teal` pupil at 20% that circles every 3 seconds. Smaller rings are the ring alone.
- With reduced motion the arc holds still at the top and fades to 40% over one second and back over the next, and the pupil rests in the middle.
- Pull to refresh in the iPhone and Mac apps (`.ringRefreshable`) draws it at 28pt with `progress`: the arc fills as the pull nears the trigger with a dim pupil, closes and lights the pupil at the trigger, then spins while the refresh runs. Its sizes come from `PULL_REFRESH` in the same brand file. The web component takes the same `progress`.

**The consumer provides** `size` in pixels (16 by default), `progress` from 0 to 1 only for a pull to refresh, and a `label` when the ring stands alone for the work ("Running", "Planning"). Beside words that already say it, leave the label off and the ring is hidden from assistive technology.

**Don't** use it where the amount done is known (use `ProgressBar`), for a page's first load (use skeletons), or in place of the working pets or the launch mascot.

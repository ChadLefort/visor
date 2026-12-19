# Meter

Storybook: [`packages/ui/src/feedback/SegmentedBar.stories.tsx`](../../../../packages/ui/src/feedback/SegmentedBar.stories.tsx) (`bun run storybook`).

Every bar in the app, drawn like the CLI's: a row of blocks, the track a faint copy of the fill.

**Use it** for any reading against a capacity (`SegmentedMeter`: usage limits, context, server load, temperatures, budgets, password strength) or work under way (`SegmentedProgress`: downloads). `SegmentedTrack` is the bar without a role, for skeletons and for comparisons whose figure is already written beside them. All three live in `packages/ui/src/feedback/SegmentedBar.tsx` and render React Aria's `Meter` or `ProgressBar`, so assistive technology hears the label and the formatted `valueLabel`.

- Track: `currentColor` at 15%, cut by a mask into 4px blocks with 2px gaps, 12px tall. `size="large"` is 20px with 6px blocks and 2px gaps, for a page's headline reading.
- Fill: `currentColor`, so a bar takes its row's color unless `color` is passed. Usage and load readings use the usage scale (`teal`, then `yellow` or `warning`, then `red` or `danger`); progress and readiness use `accent`.
- The fill grows into place over 600ms, and an indeterminate `SegmentedProgress` pulses. Both stop under `prefers-reduced-motion`.
- Keep the layout in the feature: a row of name, bar and tabular percentage, with details such as a reset time on the line beneath.

**The consumer provides** a visible label wired through `aria-labelledby` (or an `aria-label`), `value`, `maxValue` when it isn't 100, and a human-readable `valueLabel` (such as `"78%, 12.5 of 16 GB"` or `"62 of 100 MB"`).

**Don't** convey a threshold by color alone; always pair the bar with its number or level word.

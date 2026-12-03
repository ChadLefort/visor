# Dialog

Storybook: [`packages/ui/src/dialogs/ConfirmDialog.stories.tsx`](../../../../packages/ui/src/dialogs/ConfirmDialog.stories.tsx) (`bun run storybook`).

The light confirm dialog: a flat panel over a faint tint and blur, asking one question with two answers.

**Use it** before something that cannot be undone or that stops work: Remove, Stop, Discard. `ConfirmDialog` in `packages/ui/src/dialogs/ConfirmDialog.tsx` is a React Aria alert dialog in a `Modal`. Longer forms use `FormModal` (the same panel with a header, a scrolling body and a footer rule, full screen on phones).

- Overlay: `overlay-tint` under `overlay-blur` (6px). No darkening.
- Panel: `panel` fill, 1px `border`, `radius-xl`, 24px padding, at most 560px wide, **no shadow**.
- Heading at 20px, body at 1.6 line height, both 16px apart.
- Actions right-aligned, 12px apart: Cancel (`button-quiet`) then the confirm button.

**The consumer provides** the title as a question naming the thing ("Remove PROJ-1234?"), one or two sentences on the consequence, the confirm label as a verb ("Remove"), and an optional `pendingLabel` while it runs. Escape is disabled while pending.

The default `tone="stop"`, for what can't be taken back, draws the confirm button as the danger button (`button-danger`, shown); `tone="primary"`, for what can be done again, gives the teal primary.

**Don't** add a shadow, a gradient header or an icon badge.

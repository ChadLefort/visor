# Segmented

Storybook: [`packages/ui/src/controls/controls.Segmented.stories.tsx`](../../../../packages/ui/src/controls/controls.Segmented.stories.tsx) (`bun run storybook`).

A compact single-choice strip where a raised highlight slides to the selected option.

**Use it** for 2 to 4 short, mutually exclusive views or modes. `packages/ui/src/controls/controls.tsx` exports three React Aria wrappers that share `.segmented`, `.segment` and the sliding `.segment-indicator` (`SelectionIndicator`):

- `Segment`: inside a `RadioGroup` for form choices and settings (Manual / Auto). `Segmented` in `Segmented.tsx` draws the whole group from `{ id, label }` options; use `Segment` itself only when an option needs more than a label.
- `SegmentTab`: inside `Tabs` / `TabList` when each choice switches a `TabPanel` (Overview / Changes / Checks).
- `SegmentToggle`: inside a single-selection `ToggleButtonGroup` (`disallowEmptySelection`) for view toggles (Unified / Side by side).

**Visuals.** Track `.segmented` sits on `bg` with 1px `border`, `radius-md` and 3px padding. Unselected labels draw in `muted` (`text-sm`, weight 500) and brighten to `text` on hover; the active `.segment-indicator` fills `panel-light` with `shadow-raised` and slides with `--motion` (`--ease-out`), turning off under `prefers-reduced-motion`. On coarse pointers, each segment grows to `touch-target` (44px).

**The consumer provides** a visible `Label` or `aria-label` on the parent group and short 1 to 2 word labels for each choice.

**Don't** use segmented controls for more than 4 options or long labels (use `RadioGroup` rows or `Select` instead).

# RadioGroup

Storybook: [`packages/ui/src/controls/controls.RadioGroup.stories.tsx`](../../../../packages/ui/src/controls/controls.RadioGroup.stories.tsx) (`bun run storybook`).

A vertical list of mutually exclusive choices, one option per row.

**Use it** when options need full phrases, descriptions or more than three or four choices where a segmented strip would crowd. Render React Aria's `RadioGroup` (`.field`) with a `RadioField` per choice around a `RadioButton` with class `radio-row` and a `.radio-indicator` child (`packages/ui/src/assets/styles/components.css`).

- Row: `.radio-row`, `control-height` (40px) minimum height, `space-2` by `space-3` padding, `space-3` gap, `radius-sm`.
- States: hover fills `surface-hover`; selected fills `accent-soft`; disabled drops to `disabled-opacity` (50%) with `not-allowed` cursor.
- Indicator: `.radio-indicator` is a 16px circle (`radius-pill`) with a 1px `border-strong` ring at rest and a 5px `accent` ring when selected.
- Validation: attach React Aria's `FieldError` inside the `RadioGroup` for invalid state messaging.

**Focus.** Keyboard focus draws the 2px `info` focus ring inside the `.radio-row` (`focus-ring-offset` -2px).

**The consumer provides** a `Label`, controlled or default `value`, clear sentence-case labels for every choice, and `FieldError` when selection is required.

**Don't** use a `RadioGroup` for an independent on/off toggle (use `Switch` or `Checkbox`).

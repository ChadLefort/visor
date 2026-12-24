# Checkbox

Storybook: [`packages/ui/src/controls/controls.Checkbox.stories.tsx`](../../../../packages/ui/src/controls/controls.Checkbox.stories.tsx) (`bun run storybook`).

A labelled checkbox for confirming one thing, as under Device sign-in in Settings, Account.

**Use it** when the owner must tick a statement before acting. For settings that apply at once, use a Switch.

- Box: 20px square, `radius-xs`, 1px `muted` border on `panel-dark`.
- Checked: `accent` fill and border with a check in `on-accent`.
- Row: 36px minimum, `space-3` from box to label, label wraps.
- Keyboard focus rings the box with the `info` focus ring.

**The consumer provides** the label text, `isSelected` and `onChange`. Render React Aria's `CheckboxField` around a `CheckboxButton` with class `checkbox` and a `.checkbox-indicator` child (`packages/ui/src/controls/assets/checkbox.css`).

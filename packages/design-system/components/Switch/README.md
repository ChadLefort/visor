# Switch

Storybook: [`packages/ui/src/controls/controls.Switch.stories.tsx`](../../../../packages/ui/src/controls/controls.Switch.stories.tsx) (`bun run storybook`).

An on or off setting that applies at once, with its label on the left and the track on the right.

**Use it** for settings that take effect immediately ("Messages on opposite sides", "System alerts"). React Aria's `SwitchField` around a `SwitchButton` with class `switch` and a `.switch-track` child.

- Track: 36 by 20px pill, `panel-light` with a 1px inset `border`; the 14px knob is `muted`.
- On: the track fills `accent` and the knob turns `on-accent`, sliding 16px right.
- Disabled: `disabled-opacity` (50%).
- Keyboard focus: the focus ring inside the track, through React Aria's `data-focus-visible`.
- Label to track gap is `space-4`. Settings wrap a switch in a `panel-dark` box with `border-subtle` and `radius-md`, and a `muted` hint under the label.

**The consumer provides** the label (and optional hint), `isSelected` and `onChange`.

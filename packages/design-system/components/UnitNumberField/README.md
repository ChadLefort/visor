# UnitNumberField

Storybook: [`packages/ui/src/forms/UnitNumberField.stories.tsx`](../../../../packages/ui/src/forms/UnitNumberField.stories.tsx) (`bun run storybook`).

A compact numeric input sized to its allowed range, with its unit drawn inside the box on the right and optional steppers at its ends.

**Use it** for durations, limits, ports, counts and caps. `UnitNumberField` in `packages/ui/src/forms/UnitNumberField.tsx` wraps React Aria's `NumberField` and sizes the input in `ch` from `minValue`, `maxValue`, `formatOptions` and `placeholder`.

- Box: `.field-box` (`.unit-number-group`), `control-height` tall, `radius-sm`, 1px `border` on `bg`, tabular numerals (`font-variant-numeric: tabular-nums`), clicking anywhere in the box focuses the value.
- Unit: `dim` text inside the box (`aria-hidden="true"` while still linked via `aria-describedby` so screen readers announce "5 minutes"). Singular and plural forms share one grid cell so the box width and `+` stepper never shift.
- Steppers (`steppers`): 28px `icon-button` minus and plus controls (`44px` full-height touch targets on coarse pointers). Arrow and Page keys step either way.
- Invalid switches the border to `danger`; disabled dims the box once to `disabled-opacity` (50%) without double-dimming its children.

**The consumer provides** `label` (or `labelHidden` inside a labelled range group), `unit` (string or `{ one, other }`), bounds (`minValue`, `maxValue`, `step`), optional `description`, `formatOptions` and `steppers`.

**Don't** stretch a short number field across a full card when its value is only a few digits wide.

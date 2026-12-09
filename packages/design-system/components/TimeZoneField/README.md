# TimeZoneField

Storybook: [`packages/ui/src/forms/TimeZoneField.stories.tsx`](../../../../packages/ui/src/forms/TimeZoneField.stories.tsx) (`bun run storybook`).

An IANA time zone picker built on React Aria `ComboBox`, searchable by any part of the zone name.

**Use it** wherever schedules or reminders depend on a time zone. `TimeZoneField` in `packages/ui/src/forms/TimeZoneField.tsx` populates options from `Intl.supportedValuesOf('timeZone')` (preserving the current value even if uncommon) and filters case-insensitively with `useFilter({ sensitivity: 'base' })`.

- Field: `.field` with a `.field-box` `.combo-group` combining `Input` (`noPasswordManager`) and a trailing chevron `Button` inside one 40px `bg` box.
- Popover: opens on focus (`menuTrigger="focus"`) in the standard `.popover` `ListBox`, showing zone names with underscores replaced by spaces.
- Selection: commits only string keys so partial typing never writes an invalid IANA zone.

**Focus.** Tab focus rings the entire `.combo-group` once (`.field-ring`) rather than the inner input alone.

**The consumer provides** `value` (IANA zone id such as `"America/Chicago"`), `onChange` and optional `isDisabled`.

**Don't** replace this with a plain `Select` (hundreds of zones need keyboard filtering) or allow arbitrary free text to save.

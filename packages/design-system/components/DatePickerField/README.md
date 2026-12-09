# DatePickerField

Storybook: [`packages/ui/src/forms/DatePickerField.stories.tsx`](../../../../packages/ui/src/forms/DatePickerField.stories.tsx) (`bun run storybook`).

A date, or date and time, entered by keyboard segments or chosen from a month calendar in a popover.

**Use it** for due dates, schedules and calendar jumps. `DatePickerField` in `packages/ui/src/forms/DatePickerField.tsx` combines React Aria's `DatePicker`, `DateInput`, `DateSegment` and `Popover` with `MonthCalendar` (`packages/ui/src/forms/MonthCalendar.tsx`).

- Group: `.date-group` is a `.field-box` (`control-height`, 1px `border`, `radius-sm`, `bg`) with tabular numerals and a trailing `icon-button` calendar trigger.
- Segments: `.date-segment` highlights the focused segment in `accent` with `on-accent` text; literals and placeholders draw in `dim`.
- Calendar popover: `.popover.calendar-popover` holds `MonthCalendar`, with previous/next month buttons, month heading and 36px `.calendar-cell` day buttons. Selected days fill `accent` with `on-accent` text; disabled or unavailable days dim to `disabled-opacity` (50%).
- Granularity: `'day'` (default) for dates alone, or `'minute'` for date and time.

**Focus.** One `info` focus ring outlines `.date-group` on keyboard focus; individual segments highlight in `accent` without drawing nested rings.

**The consumer provides** `label`, controlled `value` and `onChange` (`@internationalized/date` `DateValue`), optional `granularity`, `minValue`, `isDisabled`, `isRequired` and `error`.

**Don't** format raw date strings in a plain `TextField` when a calendar value is expected.

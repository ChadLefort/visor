# Select

Storybook: [`packages/ui/src/controls/controls.Select.stories.tsx`](../../../../packages/ui/src/controls/controls.Select.stories.tsx) (`bun run storybook`).

A picker: a field-shaped trigger showing the current choice, opening a list box in a popover.

**Use it** for one choice from a short list (a model, a theme, a project). The trigger is `select-trigger` inside `.field`: the same 40px shape as a text field, the value truncating with an ellipsis and a `chevron-down` in `dim` at the right.

**The list.** A `popover` (fill `panel`, `border`, `radius-lg`, `shadow-popover`, `space-1` padding). Rows are 36px, `space-2` by `space-3` padding, `radius-sm`, `text-sm`. The keyboard row fills `surface-hover`. The chosen row is `accent` text with a check at the right, never a filled row. Disabled rows are `dim`.

**The consumer provides** a label, the items (id and plain name, optional icon or count), the selected id and `onChange`. Use `SelectField` (`packages/ui/src/controls/SelectField.tsx`). For options or a value drawn another way, put a `SelectMenu` (`packages/ui/src/controls/SelectMenu.tsx`) inside React Aria's `Select`.

**Don't** fill the selected row with the accent, or use a Select for two options (use a Switch or segmented control).

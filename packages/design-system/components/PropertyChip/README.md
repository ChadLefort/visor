# PropertyChip

Storybook: [`packages/ui/src/controls/PropertyChip.stories.tsx`](../../../../packages/ui/src/controls/PropertyChip.stories.tsx) (`bun run storybook`).

One property of an item as a pill chip that opens its own small editor in a popover, or a sheet on phones.

**Use it** under an item's title for properties like due date, project or priority. `PropertyChip` in `packages/ui/src/controls/PropertyChip.tsx`; wrap a row of them in `PropertyChips` with a group label.

- Set: a filter chip (34px, `radius-pill`, `border`, `muted` text, `space-2` icon gap) showing the icon and the value. Hover turns the border `border-strong` and the text `text`.
- Empty: a dashed border, `dim` text, a `plus` icon and the property's name ("Due date").
- Placeholder: the default that applies, shown faintly with the property's icon.
- Warning tone: for a set value that needs a look, like an overdue date: `warning` text and a border mixed 45% toward `warning`.
- Values truncate at 28ch. Phones raise the chip to 44px.

**The consumer provides** `label` ("Due date"), `value` and or `placeholder`, a 14px Lucide `icon`, an optional `tone="warning"`, and the editor as children. The accessible name reads "Due date: Nov 7, 1:00 PM" or "Add due date".

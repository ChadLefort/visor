# IconButton

Storybook: [`packages/ui/src/controls/controls.IconButton.stories.tsx`](../../../../packages/ui/src/controls/controls.IconButton.stories.tsx) (`bun run storybook`).

An icon-only button whose label is both its accessible name and its tooltip.

**Use it** for toolbar and row actions where an icon is clear: refresh, copy, close, search, toggles. `IconButton` in `packages/ui/src/controls/controls.tsx` wraps React Aria's `Button` in a `TooltipTrigger` (100ms delay) and shows `label` in a `Tooltip` below it by default.

- At rest the glyph is `dim` on no fill; hover fills `surface-hover` and turns the glyph `text`.
- A toggle that is on (`aria-pressed="true"`) shows `accent` on `accent-soft`.
- `copy-button` is the 28px variant for copy actions; `CopyButton` swaps its icon to a check and its label to "Copied".
- `RefreshButton` disables itself and spins its `refresh-cw` icon while data loads.

**Shape.** `control-height` (36px) square minimum, `space-1` padding, `radius-pill`, no border. Disabled is `disabled-opacity` (50%).

**The consumer provides** `label` (required, plain words like "Refresh tickets"), one 15 to 16px Lucide icon as children, `onPress`, and optionally `placement` for the tooltip.

**Don't** put text beside the icon (that is a `Button`) or leave the label out.

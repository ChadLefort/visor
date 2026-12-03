# Tooltip

Storybook: [`packages/ui/src/controls/controls.Tooltip.stories.tsx`](../../../../packages/ui/src/controls/controls.Tooltip.stories.tsx) (`bun run storybook`).

A short label that appears beside a control on hover or keyboard focus.

**Use it** through `IconButton`, which shows its label as a tooltip, or wrap a control in `TooltipTrigger` (100ms open delay, no close delay) with a `Tooltip` from `packages/ui/src/controls/controls.tsx`.

- Fill `sidebar`, 1px `border`, `radius-sm`, `shadow-popover`, `text` at 13px with 1.4 line height, 6 by 9px padding, at most 320px wide.

**The consumer provides** the words: the control's name in plain words ("Refresh tickets", "Copy branch name"). No sentences, no keyboard hint unless the control has one.

**Don't** put anything essential only in a tooltip; phones have no hover.

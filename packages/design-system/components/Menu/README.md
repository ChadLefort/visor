# Menu

Storybook: [`packages/ui/src/context-menu/ContextMenu.stories.tsx`](../../../../packages/ui/src/context-menu/ContextMenu.stories.tsx) (`bun run storybook`).

A popover menu of actions, as right-click menus and overflow menus show them.

**Use it** for actions on a thing. Right-click menus come from `useContextMenu` in `packages/ui/src/context-menu`: pass grouped items from `onContextMenu` and give destructive items the danger tone. Never use browser or Electrobun menus.

- Popover: `panel` fill, `border`, `radius-lg`, `shadow-popover`, `space-1` padding, 220 to 320px wide.
- Rows: 36px (44px on touch), a 16px icon column in `muted`, the label, then any key hint in `dim` mono `text-xs`. The keyboard row fills `surface-hover` and its icon turns `text`.
- Danger items: `danger` text and icon; focused, they fill `danger-soft`.
- Groups sit apart with a 1px `border-subtle` separator.
- In choice menus, the chosen row is `accent` text with a check, never a filled row.

**The consumer provides** grouped items: label, Lucide icon, optional shortcut, tone, disabled state and handler.

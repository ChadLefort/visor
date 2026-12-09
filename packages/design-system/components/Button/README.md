# Button

Storybook: [`packages/ui/src/controls/controls.stories.tsx`](../../../../packages/ui/src/controls/controls.stories.tsx) (`bun run storybook`).

One shared button with four looks: primary (teal) for the next action, secondary (the default), quiet for low-stakes actions, and danger for destructive ones.

**Use it** for every text button. Feature CSS adds layout around it, never another look.

- `button button-primary` (also `button-approve`): the next action in a view, such as **Approve** or **Start**. Fill `accent`, label `on-accent`, weight 600, hover `accent-hover`. One per view.
- `button`: secondary. Fill `panel`, border `border`, label `text`; hover `surface-hover`, pressed `surface-active`.
- `button button-quiet` (ghost): transparent with `muted` text; hover fills `surface-hover` and turns the text `text`. Cancel in dialogs.
- `button button-danger`: `danger` text on `danger-soft` with `danger-border`. Remove, Stop, Delete.

**Shape.** `control-height` (40px) tall, `space-4` side padding, `space-2` icon gap, `radius-sm`, `text-sm` at 500. Disabled is `disabled-opacity` (50%) with a not-allowed cursor.

**The consumer provides** a short verb label in sentence case ("Approve", "Open pull request"), an optional 16px Lucide icon before it, and `onPress`. Render React Aria's `Button` from `react-aria-components`, which sets `data-hovered`, `data-pressed`, `data-focus-visible` and `data-disabled` for these styles.

**Focus.** Keyboard focus draws the 2px `info` ring inside the button (`focus-ring-offset` -2px).

**Don't** add gradients, glows, colored shadows or a second primary in the same view. Approval waits use the warning tone in their message, not a yellow button.

# VimModeBadge

Storybook: [`packages/ui/src/vim/VimMode.stories.tsx`](../../../../packages/ui/src/vim/VimMode.stories.tsx) (`bun run storybook`).

The current Vim mode as a small mono badge, styled like the composer's, beside a Vim-enabled field.

**Use it** wherever Vim keys are on: the composer, the finder, the palette and the Markdown editor. `VimMode` in `packages/ui/src/vim/VimMode.tsx` renders `NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `SEARCH` or `COMMAND`.

- Insert: `accent` text and `accent-border`.
- Normal and command: `info` text and `info-border`.
- Visual, visual line and search: `yellow` text and border.

**The ring follows the badge.** A Vim field always shows its focus ring, in the mode's color: `info` in normal mode, `accent` in insert, `warning` in visual. The composer's shell mode is the one other recolor: a `purple` (magenta) ring, so a command never looks like a message.

**Shape.** 22px tall, `space-2` padding, 1px border, `radius-sm`, JetBrains Mono `text-xs` at 600 with line height 1.

**The consumer provides** the mode name, or nothing to hide the badge.

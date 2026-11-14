# Card

Storybook: [`packages/ui/src/assets/styles/components.Card.stories.tsx`](../../../../packages/ui/src/assets/styles/components.Card.stories.tsx) (`bun run storybook`).

A raised section: a flat `panel` surface with a faint border, holding one group of content.

**Use it** for dashboard sections, project cards and settings groups. Class `card`: `panel` fill, 1px `border-subtle`, `radius-lg`. Feature CSS adds padding and layout (usually `space-4` to `space-6`).

**The consumer provides** the content: a heading in `text` (18px at 600 or `text-sm` at 600 in `muted` for a list section), then rows or body text. Secondary detail goes behind a disclosure.

**Don't** add a colored rail on any edge, a gradient, a glow or a colored shadow. Show kind or state with a tint, an icon, a dot or text.

# Badge

Storybook: [`packages/ui/src/assets/styles/components.Badge.stories.tsx`](../../../../packages/ui/src/assets/styles/components.Badge.stories.tsx) (`bun run storybook`).

A small mono pill for a key, count or status word, beside the thing it describes.

**Use it** for ticket keys, counts and one or two word states. Always text, so a state never rests on color alone.

- `badge`: `muted` on `panel-light`.
- `badge badge-accent`: `accent` on `accent-soft`, for ready or running.
- `badge badge-warning`: `warning` on `warning-soft`, for approval and waiting.
- `badge badge-danger`: `danger` on `danger-soft`, for blocked and failing.

**Shape.** `radius-pill`, 2px by `space-2` padding, JetBrains Mono `text-xs` at 500 with 1.6 line height, `space-1` gap before an optional 12px icon.

**The consumer provides** the text (and optionally an icon). Counts beside a section heading use `subtle-count`, the same look without the icon gap.

**Contrast.** `muted` on `panel-light` is 4.05:1 in Catppuccin Latte, and `danger` on `danger-soft` misses 4.5:1 in Dracula and Nord. Both are the themes' own values; keep the badge text short and pair it with a heading.

**Don't** add a colored stripe or dot border, or use a badge as a button.

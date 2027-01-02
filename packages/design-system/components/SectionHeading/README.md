# SectionHeading

Storybook: [`apps/app/src/web/shared/SectionToggle.stories.tsx`](../../../../apps/app/src/web/shared/SectionToggle.stories.tsx) (`bun run storybook`).

A sidebar section's heading: a toggle that folds the list, its name, a count, and actions on the right.

**Use it** above each sidebar list (Needs you, Working, Chats, Projects). `ticket-heading` holds a `ticket-heading-toggle` (React Aria button, `SectionToggle` in `apps/app/src/web/shared/SectionToggle.tsx`) and `ticket-heading-actions`.

- Name: `nav-heading`, `text-sm` at 600 in `muted`, `space-3` side padding; hover turns it `text`.
- Chevron: a 14px Lucide `chevron-right`, turned 90 degrees while expanded (120ms).
- Count: `subtle-count`, mono `text-xs` in `dim` with no fill.
- Actions: `control-height` (36px) icon buttons such as Refresh.
- Spacing: `space-4` above, `space-2` below.

**The consumer provides** the section name as the user sees it, the count, `aria-expanded`, and any actions. The list folds and stays as the owner left it.

**Don't** add an eyebrow label above it or uppercase it.

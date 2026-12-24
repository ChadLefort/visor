# Disclosure

Storybook: [`packages/ui/src/controls/controls.Disclosure.stories.tsx`](../../../../packages/ui/src/controls/controls.Disclosure.stories.tsx) (`bun run storybook`).

An expandable section that keeps logs, tool output and secondary details one click away.

**Use it** for collapsible evidence, step logs, overflow lists and optional settings. Render React Aria's `Disclosure` with a `Button` (`slot="trigger"`) and a `DisclosurePanel`.

- Trigger: carries `aria-expanded` automatically and pairs a rotating `ChevronRight` (0deg collapsed, 90deg expanded, 120ms transition) with a short plain label.
- Motion: `packages/ui/src/assets/styles/motion.css` moves the panel's height (`--disclosure-panel-height`) with a transition and fades its content in with `disclosure-in`, both at `--motion` and `--ease-out`. Neither runs under `prefers-reduced-motion`.
- Native alternative: simple static details blocks can use `<details>` with `.disclosure-summary`, which replaces the browser triangle with the same rotating chevron.

**The consumer provides** a clear trigger label naming what is hidden inside, optional controlled `isExpanded` / `onExpandedChange`, and the collapsible content inside `DisclosurePanel`.

**Don't** hide blockers, errors or the consequences of an approval inside a collapsed disclosure.

# HeroUI

Researched on 8 November 2026, against HeroUI 3.2.7 and Visor's `main` at `de1808e4`.

## Question

Should Visor replace its own controls in `packages/ui` with [HeroUI](https://heroui.com/), a component library built on React Aria Components? The appeal is nicely made components without writing each one by hand.

## What Visor has today

- **Controls are React Aria Components with Visor's CSS.** `controls.tsx` is a thin layer: `Button`, `Input`, `TextArea`, `Tooltip`, `IconButton` and two small buttons built on them. Most features import React Aria Components directly; 208 files do. The looks live in `components.css` (807 lines, one definition per control) and in feature CSS (125 files, about 24,200 lines, with 337 selectors on React Aria state attributes such as `[data-hovered]` and `[data-selected]`).
- **Usage outside stories and tests:** 415 `Button`, 121 `IconButton`, 61 `TextField`, 39 `Dialog`, 34 `Menu`, 33 `Popover`, 29 `Tooltip`, 28 `RadioGroup`, 27 `Modal`, 25 `ListBox`, 21 `Switch`, 14 `Select`, 11 `Autocomplete`, 7 `GridList`, 5 `Checkbox`, and one or two each of `ComboBox`, `Tabs`, `Tree`, `Slider`, `DatePicker` and the color pickers. 247 files import `@visor/ui/controls`. Visor has no toasts.
- **Themes:** 11 built-in themes plus custom ones. Each sets a 20-color palette (`packages/shared/src/appearance/themes.ts`), `themeCss` writes it as CSS variables, and `tokens.css` derives hovers, tints and semantic colors with `color-mix`. `readablePalette` nudges text colors to 4.5:1.
- **Tailwind 4.3** loads only its theme and utilities layers, with no preflight, and maps a few colors to Visor tokens.
- **Vim navigation** finds rows and controls by ARIA role and React Aria attributes (`data-key`, `data-trigger`, `data-focus-visible`). `data-vim-*` attributes mark panes and lists, not individual controls.
- **Rules in `DESIGN.md`:** focus rings drawn inside the element, `data-tab-focus` for text fields, no gradients, no shadow on dialogs, flat token surfaces.
- **Storybook 10** renders the real controls under every built-in theme with the a11y addon set to fail on errors. `packages/design-system/` and `bun run design:system` publish tokens and guidelines from the same source.
- **First-load JavaScript** was recently cut by moving the editor and React Aria's date code out of the entry chunk.

## What HeroUI is

- **Version.** HeroUI 3 is the current major. 3.0.0 shipped on 21 March 2026, and the latest is 3.2.7 (28 October 2026), with patches every one to six weeks. It was previously NextUI. Version 2 last released 2.8.10 in March 2026 and looks frozen.
- **Built on React Aria Components.** The v3 release notes say it "migrated from React Aria hooks to React Aria Components" and replaced Framer Motion with CSS transitions. Its `Button` wraps `react-aria-components/Button`. React Aria Components 1.22.1 or later, React 19 and Tailwind 4 are peer dependencies, so Visor's pinned 1.22.1 qualifies today.
- **Styling.** Styles ship separately in `@heroui/styles`, as CSS per component with BEM classes (`.button`, `.button--primary`) that can be overridden in `@layer components`, plus `tailwind-variants` helpers. Tokens are CSS variables (oklch by default) for accent, default, success, warning and danger, each with foreground, hover and soft variants, plus background, surface, field, separator, overlay and others. Themes switch with `.dark` or `[data-theme]` on the root; there's no provider or JavaScript theme object. Dropping the styles import leaves an unstyled library.
- **Components.** It has Button, TextField, Select, ComboBox, Autocomplete, Switch, Checkbox, RadioGroup, Dropdown, Popover, Modal, AlertDialog, Drawer, Sheet, Tabs, Tooltip, DatePicker, Calendar, TimeField, ListBox, Table, Toast, Slider, Disclosure and Accordion. Components are compound (`Select.Trigger`, `Meter.Track`). It has no GridList or Tree, and Menu is documented only as Dropdown.
- **Size.** It ships as one package with per-component subpath exports and `sideEffects: false`. Bundlephobia reports 265.9 kB minified, 71.1 kB gzipped for a full import, not counting React Aria.
- **License and maturity.** Apache-2.0 since 3.0.3, before that MIT. About 31,000 GitHub stars. A paid HeroUI Pro sells extra components and templates.
- **Frameworks.** Guides cover Next.js, Vite and React Router, but not TanStack Start. With no provider it should work there, but that's unverified.
- **Churn.** v3 minors have broken APIs: 3.0.5 renamed `Text` to `Typography`, and 3.2.0 changed how Radio, Checkbox and Switch are composed.

## Fit

### Gains

- Polished defaults for spacing, motion and states that Visor now writes by hand.
- Ready components Visor lacks or would build: Toast, Table, DateRangePicker, Sheet and Drawer.
- Accessibility stays React Aria's, because HeroUI uses the same primitives.
- Theming is less of a problem than it looks. HeroUI's tokens are plain CSS variables, so one block mapping `--accent`, `--surface`, `--danger` and the rest to Visor's tokens would cover all 11 themes and custom ones without touching the palette generator.
- Vim navigation would mostly keep working, since it reads roles and React Aria attributes, which HeroUI keeps.

### Costs

- **Migration size.** Swapping `Button` inside `controls.tsx` is one change, but the 208 files that use React Aria Components directly would each move to HeroUI's compound API. The 24,200 lines of feature CSS and 337 state selectors are written against Visor's markup and class names, and HeroUI's slots render different DOM.
- **Class collisions.** Visor and HeroUI both define `.button`, and likely other generic names. Loading both means renaming one side first.
- **Design rules.** HeroUI's look would have to be checked against the `DESIGN.md` Avoid list, inside focus rings and `data-tab-focus`. Every override is CSS Visor keeps anyway, now layered over someone else's.
- **Gaps.** GridList and Tree have no HeroUI version, and neither do several pickers Visor uses, so React Aria Components stays in the codebase regardless.
- **Coupling.** Visor's React Aria upgrades would wait on HeroUI's peer range, and Visor would follow HeroUI's breaking minors.
- **Bundle.** Probably small with subpath imports, but it's new JavaScript and CSS on every page right after the first-load work. It needs `bun run bench --compare`.
- **Storybook and the design system.** Stories and `packages/design-system/` would have to document HeroUI's components with Visor's overrides, a second source to keep in sync.

## Options

1. **Full migration.** The most polish, but the cost runs to every feature, and the result is HeroUI restyled to Visor's rules, which is roughly what Visor has.
2. **HeroUI for a few complex components**, such as a future Toast or Table. This gives Visor two control systems, against "one definition per shared control", and brings in the class collisions and theme mapping for a handful of components.
3. **HeroUI without styles.** Little gain: Visor already has unstyled React Aria Components and would pay for a different API.
4. **Keep React Aria Components and borrow HeroUI's design.** Read `@heroui/styles` and the docs for spacing, motion and state details worth having, and port the good ones into `components.css` with Visor's tokens. Apache-2.0 allows copying with attribution; borrowing ideas needs none.
5. **No change.**

## Recommendation

Don't migrate. HeroUI is a sound library and a fair fit on paper: same primitives, CSS-variable theming, React 19. But its value is the visual layer, and Visor's visual layer is deliberate, token-driven and governed by `DESIGN.md`. Replacing it means rewriting most feature CSS to land near where Visor already is, while keeping React Aria Components for the gaps.

Take option 4. If the pull toward HeroUI's look is strong, the smallest first step is a one-day Storybook spike on a branch: add `@heroui/react` and `@heroui/styles` to Storybook only, map HeroUI's tokens to Visor's in one CSS block, and render HeroUI's Button, TextField, Select, Switch and Popover beside Visor's stories under One Dark, GitHub Light and Solarized Light. Note what looks better and port those details into `components.css`. Revisit adoption only if HeroUI still looks clearly better after the mapping.

## Sources

- [HeroUI v3.0.0 release notes](https://heroui.com/docs/react/releases/v3-0-0) (21 March 2026)
- [HeroUI v3.0.3 release notes, license change](https://heroui.com/docs/react/releases/v3-0-3)
- [HeroUI v3.2.1 release notes, React Aria externalized](https://heroui.com/docs/react/releases/v3-2-1)
- [HeroUI theming](https://heroui.com/docs/react/getting-started/theming), [colors](https://heroui.com/docs/react/getting-started/colors) and [styling](https://heroui.com/docs/react/getting-started/styling)
- [HeroUI framework guides](https://heroui.com/docs/react/getting-started/frameworks)
- [HeroUI component index](https://heroui.com/react/llms.txt)
- [`@heroui/react` on npm](https://www.npmjs.com/package/@heroui/react) (3.2.7, 28 October 2026)
- [`@heroui/react` on Bundlephobia](https://bundlephobia.com/package/@heroui/react) (read 8 November 2026)
- [heroui-inc/heroui on GitHub](https://github.com/heroui-inc/heroui)
- [HeroUI Pro](https://heroui.pro)

# Visor design system

The real components live in Storybook. Run `bun run storybook` and open http://localhost:6006.
Stories sit beside their source and use the app's React Aria controls, styles, fonts and built-in themes.
The artifact carries tokens, the brand book, component guidelines and the cover, with no static component renditions.

Visor is the owner's local development dashboard for running coding agents. It walks a Jira ticket or a todo through **Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit** to a green pull request, with one agent conversation per item. Around that sit plain chats and projects, **Needs you** (what is waiting on the owner), a calendar and todos, crons, a code editor, and GitHub and Jira pages. Everything runs on the owner's machine, and the desktop app is a window onto that local backend.

Every screen answers four questions: the current stage, what the agent is doing, any blocker, and the owner's next action. Logs, tool output and evidence stay one disclosure away. Errors and the consequences of an approval stay visible.

## Content fundamentals

- **Plain, direct labels.** Name the action or the thing: "Approve", "Open pull request", "Remove", "Needs you", "Due date". Buttons are verbs in sentence case.
- **Name things as the user sees them.** A ticket is "PROJ-1234", a stage is "Validate", a chat is its title. No internal ids, table names or jargon the screen doesn't show.
- **No marketing copy.** No taglines, superlatives, welcome banners, filler stats or token prices.
- **No em or en dashes.** Use a comma, a colon, parentheses or a new sentence.
- **Say it once.** Omit captions, loader messages and hints that repeat what the control already says. No status that repeats the status line.
- **Address the owner as "you"** in prompts and empty states; the agent speaks for itself in the conversation. Questions in confirm dialogs name the thing: "Remove PROJ-1234?"
- **Consequences, not apologies.** Errors say what failed and what still holds: "Its services stop and it leaves the list. The worktree and branch stay on disk."
- **No emoji** in the interface.

## Visual foundations

### Color

Visor is dark first. The default theme is Auto: **One Dark**, from the owner's One Dark style Neovim theme, on a dark system and GitHub Light on a light one. Settings, Appearance can switch to a built-in theme or a custom one, and every color in the app, hovers and tints included, follows from the theme's palette. This system carries eight of the eleven built-in themes.

- **Surfaces.** Page on `bg`, the sidebar and tooltips on `sidebar`, cards, popovers, menus, dialogs, the code editor and diffs on `panel`, inset wells on `panel-dark`, badges and the selected row on `panel-light`. Surfaces are flat token colors.
- **Text.** `text` for primary copy, `muted` for secondary text and section headings, `dim` for faint text such as placeholders, keys and resting icons. Each reads at 4.5:1 on `bg`, `sidebar`, `panel` and `panel-dark` in every theme, because the app nudges a theme's text colors toward black or white until they do (`readablePalette`). The values here are those drawn values; each note lists what was nudged.
- **Teal is the next action.** `accent` (teal in One Dark, each theme's own accent elsewhere) fills the primary button and marks what is selected or current. Label it with `on-accent`. Use `teal`, not a similar `green`, for anything running: spinners, running status, progress.
- **Warning means approval.** Approval and waiting use `warning` (yellow): Needs-you marks, approval prompts, overdue dates.
- **Danger means blocked or broken.** Blockers, errors, invalid fields and destructive actions use `danger` (red).
- **Info is focus.** `info` (blue) draws the focus ring and Vim normal mode.
- **Magenta is shell mode.** The composer's shell mode rings in `purple`, so a command never looks like a message. `purple` also tints the owner's avatar and marks merged pull requests.
- **Stages** use the `stage-*` aliases (pull requests keep GitHub's colors: draft gray, review yellow, changes red, approved green, merged purple) and always carry the stage name. **Git** decorations use `git-added`, `git-modified` and `git-deleted`.
- **Tints, not rails.** Show a kind or a state with a soft tint (`accent-soft`, `warning-soft`, `danger-soft`, `info-soft`), an icon, a dot or text.
- **Code** sits on `panel` in the editor, diffs and tool output, and on `bg-solid` in messages and the composer. Highlighting starts from VS Code Dark Plus in One Dark (each theme picks its syntax theme); diffs use the Neovim diff colors. `string` colors strings and inline code.
- Feature CSS uses tokens or a `color-mix` of tokens, never hardcoded colors. Content with its own colors, such as an image, keeps them.

### Type

- **Roboto** for the interface and **JetBrains Mono** for code, keys, badges and the Vim badge. Both ship with the app as variable woff2 files (Roboto 100 to 900, JetBrains Mono 100 to 800); nothing loads from Google Fonts.
- The base is **14px** on a computer and 16px on a phone (`text-body`, line height 1.55). Fields are `text-sm` on desktop and 16px on phones, where iOS would otherwise zoom.
- Five sizes: `text-tag` 11px (badges and counts), `text-xs` 13px (meta lines), `text-sm` 14px (body, labels, buttons), `text-md` 16px (dialog, sheet and card headings) and `text-xl` 22px (titles on settings, setup, ticket and pull request pages).
- Weights: 400 body, 500 labels and buttons, 600 primary buttons, section headings and titles.
- Sentence case everywhere. No eyebrow labels above headings.

### Spacing, size and radii

- Space on the 4px steps `space-1` to `space-10` (4, 8, 12, 16, 20, 24, 32, 40). Copy exact values from the source; don't snap.
- Controls are `control-height` tall: 36px on a computer, 44px on a phone. The one input a page opens on (a new todo, a new browser tab, a new pane) is `control-height-lg`, 48px. Menu rows are 36px. The send button, and the one main button on an empty or setup page, may be larger.
- Radii are soft and even: `radius-xs` for inline code and keys, `radius-sm` and `radius-md` for controls and rows, `radius-lg` for cards, panels and popovers, `radius-xl` for the composer, the palette and dialogs, `radius-pill` for badges and chips.

### Borders and shadows

- 1px `border` on controls, popovers and dialogs; `border-subtle` for card edges and dividers; `border-strong` for radio rings, keys and hovered chips.
- Shadows are neutral and light: `shadow-popover` lifts popovers, menus and tooltips, `shadow-raised` the selected segment. **Dialogs and the palette have no shadow**; the `overlay-tint` and a 6px blur behind them set them apart.
- `pinned-bar` with an 18px blur holds bars that stay put while the page scrolls. Drawers have no blur.

### Focus

- One ring everywhere: **2px solid `info`, drawn inside the element** (`focus-ring-offset` -2px) so it never covers a neighbor. A link in running text or a text button rings just outside its words instead.
- Every ring has rounded corners: what has no radius of its own takes `radius-sm` while it shows one, and a link in running text or a text button takes `radius-xs`.
- Rings show for keyboard focus only, through React Aria's `data-focus-visible`. A text field rings only when Tab brought focus there; a clicked field, or one a popover, menu or dialog focused, shows just its caret.
- A multi-part field, such as search with an icon, gets one ring around the whole field.
- Only Vim and shell mode recolor the ring. A Vim field always shows its ring in the mode's color (normal `info`, insert `accent`, visual `warning`), matching its Vim badge. Shell mode rings in `purple`.

### States and motion

- Hover fills `surface-hover`; pressed fills `surface-active`; selected is `accent` text, `accent-soft` or `panel-light` with an `accent-border`, never a filled accent row in a menu. Disabled is `disabled-opacity`, 50%, applied once: what sits inside a disabled box does not dim again.
- Motion is quick and settled: 120ms for control state changes, 180ms and 260ms for larger moves, 220ms for panels and sections that open, close or resize in place, easing out; a touch of overshoot only for things that drop into place, like the palette. Respect `prefers-reduced-motion`.

### Layout

- A sidebar (a 60px rail of workspace views plus the work list, Needs you on top) beside the main view under a pinned top bar. Settings has one page per section, starting with the General group; rarely changed settings go under Advanced.
- On narrow screens, use sheets and disclosures instead of page-wide horizontal scrolling. Popovers become sheets on phones.

## Iconography

- Interface icons are **Lucide** (`lucide-react`): 24px grid, 2px stroke, round caps and joins, drawn in `currentColor` at 14 to 18px. Icons take the color of their text; status icons take the status token (`teal` running, `warning` approval, `danger` blocked, `dim` stopped).
- **Brand marks** for providers, editors and services (Claude, OpenAI, GitHub, Jira, VS Code, Zed, Neovim and others) are Simple Icons and Lobe Icons paths in `packages/ui/src/marks/BrandIcons.tsx`, padded to match Lucide's visual size and drawn in `currentColor` unless shown in their brand color.
- The **Visor mark** identifies the agent (see Logos). The owner is shown by their photo or initials in `Avatar`.
- No emoji as icons, no illustrations, no decorative icon badges.

## Avoid

- **Accent rails**: a colored stripe down any edge of a message, card, row, chip, calendar event, notice or selected item, whether a border, inset shadow, pseudo-element or gradient. The only exception is the quote bar on Markdown block quotes.
- **Gradients** of any kind: background washes, radial glows, buttons, borders, text.
- **Glows and colored shadows.** Neutral, light shadows only, on popovers, menus and tooltips.
- **Frosted glass panels.** Use `overlay-blur` behind overlays, not drawers. (The Mac window's optional transparency is the one exception; floating layers stay solid.)
- Eyebrow labels above headings, marketing copy, fake profile or team controls, token prices, repeated status-line information.

Headings, labels, stage names, focus outlines, diff highlights and progress connectors are useful, not decoration.

## Accessibility

- Target **WCAG 2.2 AA**. Text reads at 4.5:1 on its grounds in every theme, and the focus ring at 3:1 on every surface. A few source pairs fall short and are flagged in their notes: `muted` on `panel-light` in Catppuccin Latte, `danger` on `danger-soft` in five themes, and the owner's initials on their tile in five themes. `border` is decorative and sits under 3:1; fields also carry a label and a `bg` fill.
- Use the shared controls and **React Aria** for interaction, with keyboard access, visible focus and accessible names. Icon-only buttons take a `label` that is also their tooltip.
- Status never rests on color alone: pair it with a word or an icon.
- Use the shared keymap and the existing Vim conventions. Right-click menus come from `useContextMenu`, never browser menus.
- Respect `prefers-reduced-motion`.

## Not synced

- Themes: Gruvbox Dark, Rosé Pine and GitHub Dark are left out (a system holds at most eight themes). Custom themes are the owner's own.
- Terminal colors, diff colors (`packages/editor`) and syntax themes (`SYNTAX_THEMES` in `packages/shared/src/appearance/themes.ts`) are not carried.
- Variables kept out of tokens.json: the `text-*` scale, `focus-ring`, `overlay-blur`, `pinned-blur`, the easing curves and durations, `input-text` and the safe-area insets.
- The Nerd Font glyph file (`nerd-glyphs.woff2`, the terminal's icon glyphs) is not carried.
- Avatar and SidebarRow need the app's data layer and have no standalone stories. Their guidelines remain here.

## Keeping it in sync

The code is the source. This is the `@visor/design-system` package. `tooling/generate.ts` writes `tokens.json` from `@visor/ui`'s stylesheets, `@visor/shared`'s themes and the app's `.user-avatar` rule, and `bun test packages/design-system/` checks that it stays in sync; after changing a color or token, run `bun run design:system` and commit what it writes. The two `mascot-*.svg` logos and the cover are brand assets: `bun run brand:build` writes them from [`packages/brand`](../brand/README.md), and `bun run brand:check` fails when they drift.

To update the artifact, ask Claude to publish `packages/design-system/` to https://claude.ai/artifact/MEM5dpiWzY46eBFfYLL9ZD, leaving out `package.json` and `tooling/`. Each file goes to `project/` at its path here, and the fonts and licenses come from the repo paths listed in `tokens.json`'s `meta.files`. The artifact stays editable, but the repo is the source: the next publish replaces anything changed there, so make changes here.

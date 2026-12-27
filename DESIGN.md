# Design

Visor keeps the current stage, agent status, blockers and next action visible. Logs and secondary detail stay behind disclosures. Errors and approval consequences stay in view.

## Colors and identity

The default palette comes from Chad's One Dark Neovim theme. The default theme choice, Auto, draws it on a dark system and GitHub Light on a light one. Users can switch to a built-in or custom theme in Settings, Appearance.

| Source                           | Location                                          |
| -------------------------------- | ------------------------------------------------- |
| Default palette                  | `packages/ui/src/assets/styles/base.css`          |
| Theme definitions                | `packages/shared/src/appearance/themes.ts`        |
| Derived colors and shared tokens | `packages/ui/src/assets/styles/tokens.css`        |
| Code highlighting                | `packages/editor/src/code-view/highlights.ts`     |
| Diff colors                      | `packages/editor/src/code-view/assets/diff.css`   |
| Backgrounds behind code          | `packages/shared/src/appearance/code-surfaces.ts` |

The Mac and iPhone apps draw the same themes from Swift. `bun run ios:contract` carries the themes over, `packages/apple/VisorLook/Palette.swift` holds the colors, and `packages/apple/VisorUI/Theme` holds spacing, controls and loading marks.

Themes define the base palette below plus cyan, green, orange and purple. Hover, tint, Git and diff colors derive from those tokens. Feature CSS must use tokens or `color-mix()` of tokens, never hardcoded colors.

The mascot (`packages/ui/src/marks/MascotMark.tsx`) identifies the app and the agent. It is a white sphere drawn in dithered dots, with a glowing accent eye and a soft halo, the only glow Visor draws. Its halo scales with the mark size, fades on light themes and disappears with reduced transparency. Home draws a larger one (`packages/ui/src/marks/MascotHero.tsx`) without the halo. The faint dots behind it belong to the page and stay put while Home scrolls.

Brand assets live in [`packages/brand`](packages/brand/README.md), and `bun run brand:build` generates icons, banners and logos from those templates. Only the mascot's pupil and lid animate, moving one dot at a time. The owner is identified by profile photo or initials (`apps/app/src/web/profile/Avatar.tsx`). Only `apps/app/src/web/runs/statusline/RunStatusline.tsx` uses terminal styling.

## Tokens

Match the token already used for each role, including spinners, status icons and animations. A running spinner uses `--teal`, not `--green`. Draw work of unknown length with `LoadingRing` (`packages/ui/src/feedback/LoadingRing.tsx`), which shares its geometry with the iPhone app through `packages/brand/src/loading-ring/loading-ring.ts`.

Default palette values (reference only, do not hardcode in feature CSS):

| Role             | Token                        | Default                         |
| ---------------- | ---------------------------- | ------------------------------- |
| App background   | `--bg`                       | `#1b1f24`                       |
| Sidebar          | `--sidebar`                  | `#21252b`                       |
| Panel            | `--panel`                    | `#282c34`                       |
| Border           | `--border`                   | `#3a404a`                       |
| Text, muted, dim | `--text`, `--muted`, `--dim` | `#eceef2`, `#afb6c5`, `#9199a8` |
| Teal, blue       | `--teal`, `--blue`           | `#4ec9b0`, `#569cd6`            |
| Yellow, red      | `--yellow`, `--red`          | `#dcdcaa`, `#ff8e87`            |

Code and diffs sit on `--panel`. Code defaults to VS Code Dark Plus colors, and diffs use Neovim diff colors. A code color that reads below 4.5:1 on any of the backgrounds in `code-surfaces.ts` is nudged toward white or black once, where the theme loads (`packages/editor/src/code-view/readable-code.ts`), and every app gets the result.

### Type, spacing and controls

Use Roboto for UI text and JetBrains Mono for code at a 16px base size. Do not shrink text to cram more on screen.

In the Mac app, words take a step from `DeskText`, as in `.font(.desk(.row))` or `.font(.mono(.caption))`. Use `tag` for counts, `caption` for notes and times, `body` for supporting text, `row` for row titles, buttons and fields, `reading` for paragraphs, `title` for sections, `cardTitle` for cards, `page` for page titles and `hero` for a page's one large line. Only symbols and one-off displays set a size by number.

Spacing, radii, type sizes and semantic colors live in `tokens.css`. Shared controls live in `packages/ui/src/assets/styles/components.css`. Feature CSS handles layout only, not custom variants of buttons, fields or cards.

| Element                       | Radius                       |
| ----------------------------- | ---------------------------- |
| Inline code and keys          | `--radius-xs`                |
| Controls and rows             | `--radius-sm`, `--radius-md` |
| Cards and panels              | `--radius-lg`                |
| Composer, palette and dialogs | `--radius-xl`                |

Use `--warning` for approvals and waiting states, `--danger` for blockers and errors, and the primary teal button for the next action.

Run `bun run storybook` to inspect shared controls. [`packages/design-system`](packages/design-system/README.md#keeping-it-in-sync) holds generated tokens, brand docs and component guidelines. After changing tokens or themes, run `bun run design:system` and publish the updated package to Claude's Design System artifact.

## Focus and menus

Draw focus rings inside the element with `--focus-ring` and `--focus-ring-offset` so they never overlap neighbors. Elements without their own radius get `--radius-sm` while focused (`base.css`). Inline links and text buttons ring outside the text with `--radius-xs`. Multi-part inputs (like search with an icon) get one ring around the full field. Only Vim-mode fields and composer shell mode (`--purple` with a **bash** badge) change the ring color.

Show rings on keyboard focus using React Aria's `data-focus-visible`, never `:focus` or `data-focused`. Because browsers mark clicked text inputs as focus-visible, fields also check `data-tab-focus` from `packages/ui/src/controls/tab-focus.ts`. Clicked fields and auto-focused dialog inputs show only their caret, while Vim list selections and Vim fields keep their rings.

Use `Tooltip` from `packages/ui/src/controls/controls.tsx`. On macOS, tooltips stay clear of the top 48px window-button strip.

Use `useContextMenu` from `packages/ui/src/context-menu` for right-click menus, with grouped items and danger tone for destructive actions. Do not use browser or Electrobun menus. The desktop app suppresses native context menus except Cut, Copy, Paste and link actions on text and links.

## Toasts

Raise toasts with `toast` from `packages/ui/src/toasts/toast.ts` for action results or background events when the page itself is healthy (failed saves that rolled back, copy/import confirmations, reconnected machines). Revert the control to its real state and include **Try again** when retrying is one call.

Keep errors inline instead of in a toast when they belong to on-screen content: field validation, failed page or panel loads, dialog blockers, persistent states (failed runs, disconnected integrations, sandbox warnings) and anything long or containing links.

All toasts sit on a plain `panel` surface with an icon (`green`, `teal`, `info`, `warning`, `danger`, or none for neutral). They appear top right under the top bar on desktop, and across the bottom on phones.

## Avoid

- **Accent rails.** Do not draw colored stripes along the edge of cards, rows, messages or notices. Use a tint, icon, dot or text instead. Markdown block quotes are the only exception.
- **Cards in cards.** Do not nest bordered or filled boxes inside a card, disclosure or dialog. Group with spacing, labels or hairline dividers, and lay out stats as rows or a plain grid. Controls, code blocks and media keep their own backgrounds.
- **Gradients.** Keep surfaces flat token colors. No background washes, radial glows, gradient buttons or gradient text. Scroll edge fades (see [Edges and scrolling](#edges-and-scrolling)) are the only exception.
- **Glows and heavy shadows.** the mascot's halo is the only glow. Popovers, menus and tooltips may use light neutral shadows; dialogs and the command palette have none.
- **Frosted glass.** Use `--overlay-blur` behind overlays, not drawers. The Mac window's optional transparency is the only exception, where page surfaces follow opacity. In the native Mac app, the Glass setting also turns the sidebar, drawers and popups to glass, except on Solid.
- **Filler chrome.** No eyebrow labels above headings, marketing copy, fake team controls, token prices or repeated status-line data.

### The marketing site

`apps/site/` is the only place for marketing copy and download calls to action, and it may put a dot grid under sections. Every other rule still applies: One Dark tokens, flat surfaces, no accent rails, no em or en dashes, no emoji, React Aria for interactions and `prefers-reduced-motion`.

Docs under `/docs` use Starlight styled with Visor's One Dark and GitHub Light themes, Roboto for text, JetBrains Mono for code and headings, and screenshots captured from the demo.

## Edges and scrolling

Content never ends at a hard cut. Where scrolling content meets a pinned header, tab row, toolbar or composer, or the end of a capped list, popover or sheet, it fades into the surface behind it over `--space-5`. Show the fade only once content runs past that edge, so a list at rest is not covered (`animation-timeline: scroll()` on the web, a scroll edge effect on Apple platforms). Pinned rows keep a solid surface so nothing shows through them.

Nothing sits flush against an edge. Inset content and controls from a panel's sides and rounded corners by at least its padding token, and end a truncated line with an ellipsis rather than a clipped word.

## Layout and accessibility

Keep labels direct. Drop captions, loader text and hints that repeat what the control already says.

Settings uses one page per section in a sidebar list, with rare options under Advanced. On narrow screens, use sheets and disclosures rather than horizontal scrolling.

Target WCAG 2.2 AA with React Aria controls, full keyboard access, visible focus, accessible names and `prefers-reduced-motion` support.

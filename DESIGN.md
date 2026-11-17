# Design

Visor shows the current stage, what the agent is doing, any blocker, and the owner's next action. Logs and secondary detail belong behind disclosures. Errors and approval consequences must stay visible.

## Colors and identity

The default palette comes from Chad's One Dark-style Neovim theme. Settings, Appearance can replace it with a built-in or custom theme, including code colors.

| Source                           | Location                                        |
| -------------------------------- | ----------------------------------------------- |
| Default palette                  | `packages/ui/src/assets/styles/base.css`        |
| Theme definitions                | `packages/shared/src/appearance/themes.ts`      |
| Derived colors and shared tokens | `packages/ui/src/assets/styles/tokens.css`      |
| Code highlighting                | `packages/editor/src/code-view/shiki.ts`        |
| Diff colors                      | `packages/editor/src/code-view/assets/diff.css` |

Themes set the palette below plus cyan, green, orange and purple. Hover, tint, Git and diff colors derive from those values. Feature CSS uses tokens or `color-mix` of tokens, never hardcoded colors. Content that has its own colors, such as an image, keeps them.

Sentinel, drawn by `packages/ui/src/SentinelMark.tsx`, identifies the agent and the app: a pixel steel sphere whose eye glows in the theme accent, with a soft accent halo around it. The halo is the one glow Visor draws: it reaches out a share of the mark's size, so an avatar's stays tight inside its tile, it fades on light themes, and it drops away with reduced transparency. Its brand lives in [`packages/brand`](packages/brand/README.md): the mark's pixels, the palette and wordmark, and every icon, banner and logo, which `bun run brand:build` writes from templates there. Only its pupil moves, inside the lens and a whole mark pixel at a time: the startup loader's Scan sweeps it left and right, and on a new chat it looks down at the composer and follows the caret while the owner types. The owner's profile photo or initials identify the owner through `apps/app/src/web/profile/Avatar.tsx`. Only `apps/app/src/web/runs/statusline/RunStatusline.tsx` imitates the terminal's appearance.

## Tokens

Match the token already used for the same role. A running spinner uses `--teal`, not a similar-looking `--green`. This applies to loading indicators, status icons and animations too.

These are the default palette values, not values to copy into feature CSS:

| Role             | Token                        | Default                         |
| ---------------- | ---------------------------- | ------------------------------- |
| App background   | `--bg`                       | `#1b1f24`                       |
| Sidebar          | `--sidebar`                  | `#21252b`                       |
| Panel            | `--panel`                    | `#282c34`                       |
| Border           | `--border`                   | `#3a404a`                       |
| Text, muted, dim | `--text`, `--muted`, `--dim` | `#eceef2`, `#afb6c5`, `#9199a8` |
| Teal, blue       | `--teal`, `--blue`           | `#4ec9b0`, `#569cd6`            |
| Yellow, red      | `--yellow`, `--red`          | `#dcdcaa`, `#ff8e87`            |

Code and diffs use the shared `--panel` background. Code starts with VS Code Dark Plus colors; diffs use the Neovim diff colors.

### Type, spacing and controls

Use Roboto for interface text and JetBrains Mono for code. The base size is 16px. Don't shrink text to fit more on screen.

Spacing, radii, type sizes and semantic colors come from `tokens.css`. Shared controls have one definition in `packages/ui/src/assets/styles/components.css`. Feature CSS adds layout, not alternate versions of buttons, fields, cards or other controls.

| Element                       | Radius                       |
| ----------------------------- | ---------------------------- |
| Inline code and keys          | `--radius-xs`                |
| Controls and rows             | `--radius-sm`, `--radius-md` |
| Cards and panels              | `--radius-lg`                |
| Composer, palette and dialogs | `--radius-xl`                |

Approval and waiting use `--warning`. Blockers and errors use `--danger`. The next action uses the primary teal button.

`bun run storybook` documents the real shared controls and their states. [`packages/design-system`](packages/design-system/README.md#keeping-it-in-sync), `@visor/design-system`, carries tokens, the brand book and component guidelines for every app and for Claude's Design System artifact. After changing tokens or themes, run `bun run design:system`, then ask Claude to publish `packages/design-system/` to the artifact.

## Focus and menus

Draw focus rings inside the element with `--focus-ring` and `--focus-ring-offset`, so they never cover a neighbor. Every ring has rounded corners: what has no radius of its own takes `--radius-sm` while it shows one (`base.css`). A link in running text or a text button rings just outside its words instead, with `--radius-xs`. A multi-part field, such as search with an icon, gets one ring around the whole field. Only Vim-mode fields and the composer's shell mode, which uses `--purple` for its ring and **bash** badge in every Vim mode, change the ring's color.

Controls show rings for keyboard focus through React Aria's `data-focus-visible`, not `:focus` or `data-focused`. Text fields need an extra check because browsers treat them as focus-visible even after a click:

- Use the root's `data-tab-focus`, supplied by `packages/ui/src/tab-focus.ts`, to show a field ring after Tab navigation.
- A clicked field or an automatically focused popover, menu or dialog field shows only its caret.
- Vim list selection and Vim-mode fields keep their rings. A Vim field's ring shows its mode.

Tooltips come from `Tooltip` in `packages/ui/src/controls.tsx`. In the Mac app they keep out of the top 48px where the window buttons sit, so a control in the top corner gets its tooltip below it.

Use `useContextMenu` from `packages/ui/src/context-menu` for right-click menus. Pass grouped items from `onContextMenu` and give destructive items the danger tone. Don't use browser or Electrobun menus.

The desktop app suppresses other right-click menus. Text fields, selections and links still get the relevant Cut, Copy, Paste and link actions.

## Toasts

Use a toast for the result of something the owner just did, or something that happened in the background, while the page itself is fine: a save or pick that failed and rolled back, a copy or import that worked, a linked machine coming back. The control returns to its true state and the toast says why, with Try again where retrying is one call. Raise it with `toast` from `packages/ui/src/toast.ts`.

Keep an error in place, not in a toast, when it belongs to something on screen: field validation beside its field, a page, panel or list that failed to load (with Try again where the content would be), anything inside a dialog that blocks its primary action, states the owner must keep seeing (a failed run, a disconnected integration, sandbox and permission warnings), and anything long or with links.

Toasts sit on a plain `panel` whatever their kind; the icon (`green` success, `teal` working, `info`, `warning`, `danger` error, none for neutral) and the words carry it. They show top right under the top bar, and across the foot of a phone.

## Avoid

- Accent rails: a colored stripe down the left (or any) edge of a message, card, row, chip, calendar event, notice or selected item, whether drawn with a border, an inset shadow, a pseudo-element or a background gradient. It reads as generated UI. Show kind or state with a tint, an icon, a dot or text instead. The only exception is the quote bar on Markdown block quotes.
- Cards in cards: a filled or bordered box inside a card, panel or dialog to hold part of its content. Inside a card, group with spacing, a label or a hairline divider, and lay out readings, stats and facts as rows or a plain grid, not a tile each. When the parts need their own boxes, make them cards of their own on the page. Controls (fields, buttons, segmented controls), code blocks and media such as a map or a photo keep their own surfaces.
- Gradients, including background washes, radial glows, buttons, borders and text. Surfaces use flat token colors.
- Glow effects or colored shadows, other than Sentinel's own halo. Neutral, light shadows may lift popovers, menus and tooltips. Dialogs and the palette have no shadow.
- Frosted glass panels. Use `--overlay-blur` behind overlays, not drawers.
- Eyebrow labels above headings, marketing copy, fake profile or team controls, token prices, or repeated status-line information.

The Mac window's optional transparency is the one glass exception. The window server blurs the desktop, page surfaces follow the chosen opacity, and floating layers remain solid.

Headings, labels, stage names, focus outlines, diff highlights and progress connectors are useful, not decoration.

### The marketing site

`apps/site/` is the one place for marketing copy: taglines and calls to download. It may also lay a dot grid under a section, after the hype video. Everything else here still applies there: One Dark tokens, flat surfaces with no gradients, no accent rails, no em or en dashes, no emoji, React Aria for interaction and `prefers-reduced-motion`. The app's own screens keep the rules above.

The docs, under `/docs` in `apps/site/`, are Starlight in the same look: One Dark for dark mode and GitHub Light for light, from the app's own themes, with Roboto for text and JetBrains Mono for code and headings. Its pages use Starlight's components rather than the app's controls, except the theme picker, which is the page's own, and its screenshots come from the demo.

## Layout and accessibility

Keep labels direct. Omit captions, loader messages and hints that only repeat what the control already says.

Settings is a page per section, grouped down the side, with rarely changed settings under Advanced. On narrow screens, use sheets and disclosures instead of page-wide horizontal scrolling.

Target WCAG 2.2 AA. Use shared controls and React Aria for interaction, with keyboard access, visible focus and accessible names. Respect `prefers-reduced-motion`.

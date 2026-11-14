# Mobile audit

An audit of every main view on a phone, made from the phone baselines in `apps/app/e2e/visual/__screenshots__/screens.visual.ts/phone-*.png` (390 x 844, demo data, the pinned Linux container) and from throwaway Chrome captures of the same demo at 360, 390 and 430 wide. Every view was also measured for page-wide sideways scroll: none scrolls sideways at 360, 390 or 430. Rows that scroll sideways on purpose, like the Board's columns, the Jira and GitHub filter chips, the Bot's facts and tabs, the palette's scopes and the markdown toolbar, are left as they are.

To check a fix by hand, run `bun run dev:demo`, open the route in Chrome, open DevTools' device toolbar and pick a 390 x 844 phone with touch. Touch matters: the tap target rules apply to a coarse pointer, as the app's other touch sizes do, so a narrow desktop window without touch keeps desktop sizes.

Fixes marked **Product choice** took the most conservative option that fixes what showed; each names the alternative.

## Fixed

### Settings: number fields cut their row divider and help short

- View: Settings, Workflow (`/settings/workflow`), and any other section with a narrow number field.
- Viewport: phones, up to 760px wide.
- What was wrong: on a phone the whole narrow field (Check Jira every, Daily spend cap) was capped at 260px, so its row divider stopped about 64px short of the other rows' and its help wrapped in a narrower column than the rest of the card. The desktop rule says a narrow field's label, help and divider keep the full width; only the phone broke that.
- Change: the 260px cap now applies only to the field's control, the number group or a select's trigger, in `apps/app/src/web/settings/assets/settings.css:768`. Desktop is untouched.
- Baseline: `phone-settings-workflow.png`.
- By hand: open `/settings/workflow` on a phone width. The dividers above Check Jira every and Daily spend cap now run the card's full width like the others, and the spend cap's help wraps at the card's width.

### Jira issue: the refresh button stretched to half the row

- View: a Jira issue (`/jira/TEST-421`).
- Viewport: phones, up to 760px wide.
- What was wrong: the header's actions shared the row as equal grid columns, which suits a pull request's three labelled buttons, but a Jira issue has an icon-only Refresh beside its Jira link. Refresh took half the row, 175px, as a borderless area with a lone icon in the middle, and the Jira link only the other half.
- Change: the row is a flex row in which labelled buttons share the space evenly and an icon button keeps its own 44px size, in `apps/app/src/web/panels/assets/panels.css:679` (comment) and `apps/app/src/web/panels/assets/panels.css:693`. The pull request's three buttons come out at the same widths as before.
- Baselines: `phone-jira-issue.png`, and `phone-github-pull.png`, which must not change.
- By hand: open `/jira/TEST-421` on a phone width. Refresh is a 44px icon at the start of the row and the Jira button fills the rest. `/github/aperture/test-chambers/pull/124` still shows Ask Visor, GitHub and Review as three equal buttons.

### Tap targets under 44px across the app

- View: every view; the worst were the sidebar's section toggles (22px), Home's Start Branch (19px) and card links (22px), the palette's scope chips (27px), the markdown editor's Write and Preview tabs (28px), to-do chips (28px), the Code view's breadcrumbs (18px), item page breadcrumbs (22px), Jira's and GitHub's tabs and status pills (30 to 34px), and every 40px button and field.
- Viewport: touch screens (`pointer: coarse`), at any width.
- What was wrong: the design system says phones raise touch targets to 44px (`packages/design-system/README.md`), but each feature did it on its own, and most hadn't.
- Change: one rule for shared controls and one line per feature control, all keyed on a coarse pointer as the app's existing touch sizes are. `--control-height` is 44px on touch (`packages/ui/src/assets/styles/tokens.css:116`), which raises every button, field, select and radio row. Shared controls with their own sizes, `.icon-button`, `.segment`, `.filter-chip` and the number field's steppers, follow in `packages/ui/src/assets/styles/components.css:580` and `:810`. Feature controls follow in their own CSS: the sidebar's rail, section toggles and New chat (`apps/app/src/web/shell/assets/sidebar.css:193`); Home's rows and Start, with its card links reaching past their text instead of growing (`apps/app/src/web/home/assets/home.css:186`); the palette's scopes (`apps/app/src/web/commands/assets/command-palette.css:187`); the markdown tabs and toolbar (`apps/app/src/web/shared/markdown-editor/assets/markdown-editor.css:200`); to-do chips (`apps/app/src/web/todos/assets/todos.css:221`, replacing the old 28px phone rule); Bot tabs (`apps/app/src/web/bot/assets/bot.css:70`); a cron run's Open chat (`apps/app/src/web/crons/assets/crons.css:187`); a project's chat toggle (`apps/app/src/web/chats/assets/chat.css:178`); Jira's status and assignee (`apps/app/src/web/jira/assets/jira.css:210`); a pull request's status (`apps/app/src/web/github/assets/github.css:19`); item page breadcrumbs, which reach past their text (`apps/app/src/web/panels/assets/panels.css:216`); Settings' back button (`apps/app/src/web/settings/assets/settings.css:93`); Calendar's run times (`apps/app/src/web/calendar/assets/calendar.css:513`); and the Code view's tabs and breadcrumbs (`packages/editor/src/browser/assets/code.css:322`, `packages/editor/src/symbols/assets/symbols.css:209`). The sidebar search and Settings' page back link read `--control-height` instead of a fixed 40px, the same size on desktop. The composer keeps its 38px buttons, as its comment says it should. Rows do get taller: Home's Needs you card shows fewer rows above the composer, and a to-do with several chips takes more room.
- Baselines: every phone baseline but `phone-chat.png`, `phone-development-details.png` and `phone-calendar-agenda.png` changed. No desktop or story baseline changed.
- By hand: open any view on a phone with touch and measure a control in DevTools: 44px tall. Toggle touch off and the desktop sizes return.

### Code view: the folder picker squeezed to a few letters

- View: the Code view (`/code`).
- Viewport: phones, up to 760px wide.
- What was wrong: the folder picker shared one row with the menu, the file tree toggle, side chats, Find file and Search, got about 92px and read "test-...".
- Change: the picker takes a line of its own below the buttons, at full width (`packages/editor/src/browser/assets/code.css:528`). No control was dropped; the toolbar is one line taller.
- Baselines: `phone-code-tree.png`, `phone-code-file.png`.
- By hand: open `/code` on a phone width. The buttons sit on the first line and "test-chambers · Project" reads in full below them.

### Board: an empty lane filled the screen

- View: the Board (`/board`).
- Viewport: phones, up to 760px wide.
- What was wrong: every lane was 88% of the screen, so an empty Backlog stood the full width with only a sliver of Ready showing.
- Change: an empty lane is 60% wide, so the next lane shows beside it (`apps/app/src/web/local-tasks/assets/board.css:427` and `:439`). Lanes stay in order and an empty one is still a drop target.
- **Product choice.** Alternatives: hide empty lanes on a phone, which loses them as drop targets, or open the Board scrolled to the first lane with cards.
- Baseline: `phone-board.png`.
- By hand: open `/board` on a phone width with an empty first lane. Its note fits, and the next lane's cards show to its right.

### Home: Needs you rows cramped beside Start

- View: Home (`/`).
- Viewport: phones, up to 760px wide.
- What was wrong: a ticket row waiting on approval put its title, its key and stage, and Start on one line, so "Fix the login redirect loop" read "Fix the log..." at 360 and "Fix the login ..." at 390.
- Change: a row with Start puts its key and stage under its title (`apps/app/src/web/home/assets/home.css:175`). Rows without an action keep one line.
- Baselines: `phone-home.png`, `phone-360-home.png` (new).
- By hand: open `/` at 360 wide. The title reads in full with Start beside it and the key and stage below.

### Top bar: no page title below 381px

- View: every page with the top bar.
- Viewport: phones up to 380px wide.
- What was wrong: a rule hid the page title below 381px, so at 360 nothing named the page.
- Change: the rule is gone from `apps/app/src/web/dashboard/assets/mobile.css` (it sat before line 401). The title already shrinks with an ellipsis when the actions need the room.
- **Product choice.** Alternative: keep hiding it, leaving the room to the actions.
- Baseline: `phone-360-home.png` (new).
- By hand: open any page at 360 wide. The title shows beside the menu.

### GitHub: an empty band at the top

- View: GitHub (`/github`).
- Viewport: phones, up to 760px wide.
- What was wrong: the page heading is hidden on phones, which left Search and Refresh alone at the right of a row above the tabs.
- Change: the row keeps the GitHub mark and the account the list reads as, @login, beside them, as Jira keeps its board chip; only the heading hides (`apps/app/src/web/github/assets/github.css:129`).
- **Product choice.** Alternative: move Search and Refresh into the tab row and drop the band.
- Baseline: `phone-github.png`.
- By hand: open `/github` on a phone width. The row reads "@cjohnson" with the GitHub mark, and Search still opens across the row.

### Calendar month: dots ran to the cell's edges

- View: Calendar, Month (`/calendar?view=month`).
- Viewport: phones, up to 760px wide.
- What was wrong: a busy day's dots sat on one line, so five or more ran to the edges of the day's cell at 360.
- Change: dots wrap at four to a line (`apps/app/src/web/calendar/assets/calendar.css:720`).
- Baseline: `phone-calendar-month.png` (the 3rd and 4th show it).
- By hand: open the month view at 360 wide with cron runs shown. A busy day's dots sit in two centred lines.

### Palette: Collapse sidebar on a phone

- View: the command palette, from a view outside focus mode such as `/board`.
- Viewport: phones, up to 760px wide.
- What was wrong: the palette offered Collapse sidebar, which collapsed the desktop sidebar, hidden on a phone, so nothing visible happened.
- Change: on a phone the command is left out unless it toggles the tickets sheet, which does open there (`apps/app/src/web/shell/useSidebarCommand.ts:13`). Toggle tickets stays.
- **Product choice.** Alternative: one Open navigation command on every phone view, opening the navigation sheet.
- Baseline: none; `phone-command-palette.png` opens on Home, where Toggle tickets rightly stays.
- By hand: open `/board` on a phone width, open the palette and search "sidebar": nothing. On Home, Toggle tickets opens the tickets sheet.

### Usage: the top card's title wrapped at 360

- View: Usage (`/usage`).
- Viewport: phones, up to 760px wide.
- What was wrong: the card for the limit closest to running out gave its reset time first claim on the line, so "Anthropic · Weekly" broke over two lines at 360.
- Change: the name keeps its line and the reset time shortens with an ellipsis (`apps/app/src/web/usage/assets/usage.css:152`).
- Baseline: none; Usage isn't captured (below).
- By hand: open `/usage` at 360 wide. "Anthropic · Weekly" sits on one line.

## Traced, not changed

- **The cron editor's sheet stays invisible for about 650ms after it opens on a touch screen.** Its Name field takes focus as it opens (`autoFocus` in `apps/app/src/web/crons/CronEditor.tsx`), and React Aria 3.53's `ModalOverlay` holds an overlay hidden, with inline opacity, clip and mask, until the on-screen keyboard that focus opens has come up (`runAfterKeyboard`, "to avoid layout shift"). Where no keyboard comes, as in an emulated phone, it gives up after 600ms. It's deliberate library behaviour, so it stays; on a real phone the sheet shows as the keyboard arrives. The visual test waits for it and says why (`apps/app/e2e/visual/screens.visual.ts`).

## Found but not fixed

- **Usage's Refresh stands alone on its row** (360, 390 and 430). The page heading is hidden on phones, as GitHub's was, which leaves Refresh by itself above the cards. Unlike GitHub there's nothing of the page's own to keep beside it. Recommended: move Refresh into the top card's heading on a phone.
- **Bot's crons filter clips its placeholder at 360** ("Filter cro"). The row holds the filter, Show crons and New cron, and is full. Fitting it means a shorter placeholder or folding Show crons to an icon, a copy or control choice.
- **Usage is not captured.** The demo's usage percentages drift upward with the server's real clock (`apps/app/src/demo/models.ts`), which also reorders the limits, so nearly the whole page would be masked.
- **A Needs you mask paints over Home's composer** in `phone-home.png` and `phone-360-home.png`. With taller rows, a row's meta sits behind the composer, and Playwright paints masks over covered elements. It is stable, but hides the composer's Link chip in those captures.

## Test notes

- The phone captures live in `apps/app/e2e/visual/screens.visual.ts` under "on a phone". Sheets and dialogs are captured on their own (`captureDialog`), since the page's masks behind them would paint over them.
- Times the server's real clock sets, like when a cron runs next or last started, get a fixed width in `apps/app/e2e/visual/screens.css`, so their masks are the same size at every hour. The calendar captures hide cron runs, as the calendar filter would, because the demo's hourly cron runs at the minute the demo started.
- The desktop `development-ticket.png` masks a ticket's start time by its text, so that mask's width can change with the hour the demo starts if the details panel shows it. It has passed so far but may flake.
- Three desktop baselines fail on today's main for reasons outside this work: `home.png` and `development-ticket.png` (the sidebar now shows ticket keys in full) and `settings.png` (Settings' Repositories became Workflow stages). They were left for whoever changed those.

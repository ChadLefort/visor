# One look across the apps

How big things are and where they go in the Mac app, the web app and the iPhone app. [`DESIGN.md`](../../DESIGN.md) covers colors, focus, toasts and what to avoid.

The Mac and web apps should look almost the same, so someone who uses both never has to relearn a page. The iPhone app follows the same rules with Apple's own text and touch sizes. Inside one app, two things with the same job always look the same.

## Sizes

| What                          | Mac                     | Web on a computer                    | iPhone                           |
| ----------------------------- | ----------------------- | ------------------------------------ | -------------------------------- |
| Page title                    | 22, `.page`             | 22, `--text-xl`                      | Navigation title                 |
| Section and card heading      | 16 semibold, `.heading` | 16 semibold, `--text-md`             | `title3` or `headline`           |
| Text, rows, buttons, fields   | 14, `.body`             | 14, `--text-sm`                      | `body`, or `subheadline` in rows |
| Chat messages and message box | 14, `.body`             | 14, `--text-sm`                      | `body`                           |
| Headings inside a message     | 16, then 14 semibold    | 16, then 14 semibold                 | `title3`, then `headline`        |
| Code inside a sentence        | 13                      | 13                                   | 15                               |
| Notes, times, supporting text | 13, `.note`             | 13                                   | `footnote`                       |
| Counts and tags               | 11, `.tag`              | 11                                   | `caption2`                       |
| Buttons, fields, bar controls | 36, `ControlHeight`     | 36, `--control-height`               | 44, and 44 on web phones         |
| The input a page opens on     | 48, `.large`            | 48, `--control-height-lg`            | 44 or more                       |
| Sidebar when first opened     | 400, `SIDEBAR_LIMITS`   | 400, `SIDEBAR_LIMITS`                | No sidebar                       |
| Widest page                   | 1520, `PageColumn`      | 1520, `.page-wide`                   | The screen                       |
| Card corners                  | 18, `Space.cardRadius`  | 18, `--radius-lg`                    | 22, `Space.cardRadius`           |
| Spacing                       | 4 to 40, `Space`        | 4 to 40, `--space-1` to `--space-10` | 4 to 40, `Space`                 |

Five text sizes are enough. Before adding a size, use the nearest one. Only symbols and one-off displays, such as the greeting on Home, set a size by number.

The large input is for a new todo, a new browser tab and a new pane. Any other control may be larger than 36 in two places: the send button, and the single main button on an empty or setup page.

## Layout

Every page on every platform follows these.

- **The eye talks.** The eye at the top of the sidebar opens **Talk to Visor**, and it's the only one in the window's bars. The house icon goes Home.
- **Home starts clean.** It opens with the eye and the greeting, **Add cards** under them until someone adds one or closes it, and the message box at the bottom. A card keeps the size it has in **Customize Home**, even with nothing to show.
- **A new chat is a page.** It has the eye, the greeting and the message box, in a project or not. It never floats over another chat. On Home, **New chat** goes to the message box already there.
- **Main pages have no title.** The sidebar already shows where you are. Home, Work, Jira, GitHub, Code and the others put their controls on the window's top row, beside the window's own buttons. In a narrow window or a pane, the controls move to a row of their own above the content. The calendar names its month among its controls.
- **A page about one thing has a title.** A chat, pull request, ticket or run keeps its name on the top row, and its controls go in the row below, so a long name never moves them.
- **One row of controls.** Filters and views sit on the left of the row, actions on the right. Related icon buttons share one capsule.
- **Controls side by side are 8 apart.** Only the window's own toolbar adds more space around a button.
- **Alerts have no icon.** The colored box and its heading already say it. The text lines up with the text below it, with the same 16 of space on every side so it stays clear of the rounded corners.
- **Results open in place.** In a chat's **Progress**, clicking a stage shows its result under it. No list repeats the stages.
- **Say it once.** A status shows in one place on a page. The details panel of a chat or ticket is the exception. It shows everything about the work, each part kept small.
- **A status label has no dot.** Its words and color already say it. A dot is only for a status with no words beside it, such as a container's health in a table.
- **The sidebar reads the same on every page.** One status icon at the start of a row, then the title, so every title starts at the same spot. The ticket number, project icon and runs sit at the end, and numbers hide when the sidebar is narrow. Runs sit under their chat beside a thin line from its icon that fades at both ends, and show their model but no stage. Needs you lists five rows, then **Show more**. Headings are 14 semibold with a plain count and the arrow after them. A folded project counts what waits, works and is finished. The next meeting sits on its own line at the top.
- **Runs fold into their chat.** A chat with runs ends in a pill with a colored dot for each one. Click it to show or hide them.
- **Every sidebar row has a quick peek.** Rest the pointer on a row, or press `K` in Vim mode and `Space` without it. The card shows its provider and model, what it asks, how far it is and its runs, and takes an answer without opening it. On the iPhone, touching and holding a chat shows the same things.
- **Nothing takes up room until it's needed.** A bar that asks for something appears when there is something to do.
- **Things side by side match.** Same height, same shape, same text size. A round mark at the end of a capsule follows the capsule's curve with the same gap all round.
- **Code keeps its buttons on the file tabs.** In a pane they sit at the right end of the tab bar, so they need no row of their own. The first tab and the buttons touch the pane's edges, with square corners on that side.
- **One width for every page.** Content and the row of controls fill the window with 20 on each side and stop growing at 1520, so filters, search and tabs stay in the same place from page to page. Jira and the calendar fill the whole window, since their columns can use the room. Chats, Settings, code and changes keep their own width.
- **Search, then filter, in one capsule.** Search is an icon. On the iPhone the order is the same, and the page's other buttons come after them. Clicking it slides the field open beside the capsule, and the icon turns into a close button. In a narrow panel, such as Git history, the field slides over what shares its row. The page's other icon buttons, such as refresh, come after the filter.
- **Filters go behind one button.** Its menu stays open while you choose, takes several choices and ends with **Clear filters**. It is one narrow column. Each group folds, **Status** comes first, and opening one closes the other. In Jira, people are photos with first names, and fold into one **Assignee** button when there is no room.
- **A … menu is our own dropdown.** Every row has an icon, groups have a line between them, and the thing you can't undo comes last in red. Right-click menus stay the system's own.
- **Buttons on a row always show.** They don't wait for you to point at the row. Only the long file lists in Git keep theirs for pointing.
- **Corners follow their container.** A tab in the corner of a rounded container, a highlighted row in a menu and a button in a capsule bend with it, with the same gap all round.
- **A row lights up inside its edges.** The highlight has rounded corners and a small gap to the sides, and its text and icon sit well inside it. The first and last row of a card follow the card's corners.
- **A bar you type in to add something looks like the message box.** Same surface, round ends, 14 text and the round button at the end, such as adding a todo.
- **Messages fill the column.** Your message is as wide as the replies and cards below it, unless messages are set to sit on both sides. All four of its corners are round.
- **Panes show only the close button.** Change content, split, maximize and move to its own window appear when you point at the pane's bar, not at the page under it. They are never inside a **…** menu.
- **Tabs look the same everywhere.** Pane tabs and browser tabs share one style. In a narrow pane, browser tabs fold into one menu.
- **The leader menu is in two parts.** After Space, the keys come first and the groups below them under **Groups**, which only shows when there are some. Each row is a key, an icon in its color and the words. The top says where you are, and the bottom says how to go back and close. `packages/ui/src/vim/key-looks.ts` owns the icons and colors.
- **Each provider has one color.** `packages/ui/src/marks/provider-marks.ts` owns it. The usage ring, its popover and the Usage page use it. With one provider, the ring shows the number and is colored by how full it is.

Check a changed bar in the real app at a narrow, a normal and a wide window, beside its neighbors.

## Differences on purpose

- **Touch.** Anything you tap is at least 44 tall on a phone, and text follows the size set on the iPhone.
- **Fields on web phones** stay at 16, because Safari zooms in on anything smaller.
- **The iPhone has no sidebar**, so its chats keep the **Needs you** and **Active** buttons that the Mac and web leave out.
- **Glass** is for controls on the Mac and iPhone. The web uses flat surfaces.
- **Fonts.** The Mac and iPhone use Apple's system font, the web uses Roboto. Code is JetBrains Mono on all three.

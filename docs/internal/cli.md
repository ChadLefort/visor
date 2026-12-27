# visor CLI internals

How the `visor` CLI builds, advertises capabilities, and talks to Visor. For user documentation, see the [CLI docs page](https://visor.chadlefort.com/docs/settings/cli/).

## Capabilities

This repo builds one `visor` binary from `apps/cli/src/index.ts` with shared commands and the generic managed provider. Its id is `default`, storing its config in `~/.config/visor/default/`. External CLIs built on [`@visor/cli-shared`](../../packages/cli-shared/README.md#building-your-own-visor) can add commands, providers, deploys, and capabilities, and run via [`VISOR_CLI_PATH`](#using-your-own-visor).

The app queries `visor capabilities` instead of checking which CLI is installed, gating features on what the CLI advertises (`packages/shared/src/cli/cli-capabilities.ts`):

```json
{
  "version": 1,
  "cli": { "id": "default", "name": "Visor", "version": "0.1.0" },
  "capabilities": ["workspaces", "environment-check", "skills", "vm-copies"]
}
```

- Extend v1 with new fields and capabilities (older readers ignore them). Bump `version` only for breaking changes.
- The app checks `version` first. Other versions resolve as `unsupported`, and errors or help text resolve as `missing`; either disables everything beyond the managed protocol.
- `runVisor` auto-adds `workspaces`, `environment-check`, `skills`, `vm-copies`, and `deploy` (when the entry defines `deployJson`). Entries declare extra capabilities like `phone` ([phone mode](managed-protocol.md#phone-mode)).
- `cli.name` is optional (single plain line, max 32 chars; invalid values are dropped). Unknown capabilities are ignored.
- The backend probes once per binary path, size, and mtime (`apps/app/src/server/cli/capabilities.ts`), with a 5 s timeout and no caching on failure. `/api/tools` passes the result to the web, where `useDeploys` (`apps/app/src/web/github/GithubView.tsx`) shows the Deploy tab only when the CLI offers `deploy`.

### Using your own visor

Setting `VISOR_CLI_PATH` in the backend environment makes `cliExecutable` (`apps/app/src/server/cli/executable.ts`) return that binary instead of the bundled or checkout build.

- Must be an absolute path to an existing executable. Invalid values throw with no fallback, PATH search, or `~` expansion.
- All callers route through `cliExecutable` or `cliBuild`, covering capabilities, providers, deploys, usage, and managed workspaces.
- `BACKEND_ONLY_ENVIRONMENT` (`apps/app/src/server/processes/environment.ts`) strips `VISOR_CLI_PATH`, `VISOR_CLI_ENTRY`, and `VISOR_CLI_OUT` from chat shells and `visor managed` runs. Sandboxed chats can't reach it, since they run no commands and their file tools read only what they review (`apps/app/src/server/files/confinement.ts`).
- In VM workspaces, commands invoking the CLI with `managed` stay on the host regardless of binary filename.
- Tests, Playwright, and the demo clear all three variables so they run the checkout CLI or a test fixture. `bun run dev` and the installed app keep them.

Each CLI entry orders its custom managed providers ahead of `generic`. `visor managed provider` reports the matching provider so the app never reads a repo's `package.json`. The backend caches the result per repo and CLI build (10 s timeout, uncached on failure) via `createRepositoryProvider` in `apps/app/src/server/repositories/repositories.ts`. Tests and the demo inject `repositoryProvider` in `ApplicationOptions`.

## Build and install

```sh
bun install --frozen-lockfile
bun run cli:build
bun run cli:install
```

- `cli:build` outputs `apps/cli/dist/visor`. Set `VISOR_CLI_OUT` to change the output path, and `VISOR_CLI_ENTRY` to build an external entry (requires `VISOR_CLI_OUT` so it never overwrites `apps/cli/dist/visor`).
- `cli:install` symlinks into `~/.local/bin/visor` (or `BIN_DIR`), refusing to overwrite regular files or other checkouts' links and leaving shell profiles untouched. It also adds the `visor-cli` skill to `~/.agents/skills`, never over one you changed or made. `bun run cli:uninstall` removes only this checkout's link (with matching `BIN_DIR`), and the skill if it's unchanged.
- Terminal links are for shell use only; Visor runs its checkout or bundled binary, never one from PATH.
- Source `apps/cli/bin/visor-wrapper.sh` so `visor wt create` can `cd` into new worktrees outside Rex. If `visor_prerun` is defined, the wrapper calls it with the arguments before each run.
- Generate zsh completions with `visor completions > "$ZSH_CACHE_DIR/completions/_visor"` after command changes.

## Worktrees

See the [CLI docs page](https://visor.chadlefort.com/docs/settings/cli/) for `visor wt` and the Worktrees page.

- **What the page reads.** `features/worktrees/overview.ts` joins the repository's worktrees, their services and the proxy's route files. It maps route files to worktrees by `readRouting(worktree).key`, and lists the ones nothing serves so the page can offer to remove them. A service is served by managed services, or by a terminal run whose route file names its process.
- **What it runs.** Starts, stops and removals go through `ManagedClient` (`managed/client.ts`), which answers `visor managed` requests in the same process. `features/worktrees/runs.ts` starts a service beside the running ones, and removes a worktree with its services.
- **Slow work.** Each start, stop, creation or removal is a mutation (`views/worktrees/useRuns.ts`), so it goes on when you leave the page and its result is there when you come back.
- **Names.** `wt create` names the worktree (`saveRouting`), and a CLI's dev servers serve its names while they run through `withRoutes`.

## Chat

`visor chat` (`packages/cli-shared/src/chat`) is a client of the running backend, like the web app. It keeps no chats of its own.

- **Folders.** Imports go one way: the server and general pieces are at the bottom, then the window's state, then keys and the shared parts of the window, then features, then the conversation, then the app that puts it all together. A feature may use another feature, but only one way. `bun run lint` fails when folders import each other in a ring, types included, and names the shortest one (`tooling/lint/chat-folders.ts`). Tests and fixtures don't count, because they open the whole window.
  - Server and general: `backend/` and `status-line/`. Colored code, diffs and Markdown are in `packages/cli-shared/src/code`, and opening links, pages and the browser in `navigation/`. What every section uses, chat included, isn't in `chat/` at all: see [Pages](#pages).
  - The window's state: `drafts/` holds what isn't sent yet. `screen/` holds the store, its other slices and the window's layout. A feature's slice goes in one of these, because the store imports it and the feature imports the store.
  - Keys and shared parts: `keys/`, `window/` and `dock/`.
  - The app: `app/` draws the whole window. The start screen (`start/`) sits just below it, since it uses parts of the conversation.
- **Sign-in.** `backend/session.ts` runs `visor durable session` and trades the claim for the owner's cookie at `LOCAL_LAUNCH_PATH`, the route the desktop app uses. The cookie stays in memory. On a 401 it asks for a new one.
- **Live state.** `backend/live.ts` follows the same event streams as the web app and puts each snapshot in the query cache. Actions post to the app's routes and leave their answers unread, because the stream brings the change.
- **Shared rules.** What a tool call shows, how calls group, context usage, stage progress, model grouping and what `@` offers come from `packages/shared` (`transcript/`, `chats/`, `models/`, `composer/`), so the terminal and the web app agree. Move a web rule there when the terminal needs it.
- **Paths and query keys.** `packages/shared/src/api/api-paths.ts` lists the server routes the terminal uses, a chat's own among them, and the type check compares them with the routes the server has. The Git panel's are in `GIT_ROUTES` (`packages/shared/src/git/git.ts`). Read an answer with `useRead` or `answerQuery` (`backend/useRead.ts`), which cache it by its path, so every reader of one path shares one request. Everything else has its key in `backend/query-keys.ts` or in the feature that owns it. Lint flags paths and keys written inline, as in the web app.
- **Slash commands.** `packages/shared/src/composer/conversation-commands.ts` says what each command is called and when it applies. The terminal and the web app only pass what running one does. Commands that act on the terminal itself are in `composer/useBoxCommands.ts`, for an open chat and a new one.
- **Code colors.** Diffs, file contents and code blocks are colored by the server's `POST /api/code/highlight` in the theme's own code theme, as on the iPhone. `code/code-colors.ts` hands OpenTUI the answer in place of its parser. A blob over the route's limit stays plain. The route has no terminal output, so `code/terminal-spans.ts` reads the ANSI codes itself.
- **Message box.** `composer/useDraftColors.ts` colors the draft through the same route, as Markdown or as bash after `!`. Key handlers read the text box, not React state, because a burst of keys arrives before the next draw.
- **Images and files.** `packages/shared/src/images/attachments.ts` owns the image types, limits and when an image is shrunk, and `composer/uploads.ts` there owns the limit for other files and how they're written into a message. A draft holds both in one `attachments` list, and `images/useAttachments.ts` adds and removes them. One still being read or uploaded is in that list too, as `waiting`, so it holds up sending, moves with a draft that is set aside, and is dropped with a draft that is cleared. It isn't saved to disk. Files that aren't images go to `POST /api/uploads` when attached, as in the web app, and are removed there when they come off the draft. A sent file opens through Visor's own page, which sandboxes it, because a default app could run it. `images/read-image.ts` shrinks with `Bun.Image`, which also reads the clipboard on macOS and Windows. Terminals paste a dropped file as its path, so `composer/usePaste.ts` attaches a paste that holds nothing but paths of images. A terminal can't tell a drag from a paste, and people paste paths to talk about files, so any other path stays text and `Ctrl-S` offers to attach it (`pastedIn` in `drafts/drafts.ts`).
- **Drafts.** `screen/keep-drafts.ts` saves unsent drafts in `~/.config/visor/chat-drafts/`. Each window writes only its own file, named with its process ID. A new window takes over files that were left or whose process is gone, and joins their drafts to its own. It drops an entry it can't read and leaves a file it can't read where it is. `screen/outgoing.ts` builds what is sent, with its images, files and the files picked with `@`. It also hands out request IDs, and what comes back unsent keeps its ID with it in `unsent` until it changes, so sending it again can't post it twice, whatever else the chat was sent in between.
- **Vim keys.** The `vim` setting comes with the dashboard stream. `setMode` in `screen/store.ts` allows normal mode only while it's on. `popup/Picker.tsx` handles them for every pop-up list.
- **Lists above the message box.** Splits, runs, councils, subagents, waiting messages, open comment threads and what goes with your next message are each a `DockList` (`dock/dock-list.ts`), a plain description of rows, their moves and one button. `conversation/dock-holds.ts` says which lists a chat has, for the lists and for `Space s`, and `conversation/useDockLists.ts` builds and orders them. `nextButton` in `dock/dock-list.ts` decides what `Ctrl-Y` does: approve a waiting stage, or else press the button of the list with the cursor, or else the first button there is. A list that can't go on yet keeps its button as a `heldButton`, which says why, so `Ctrl-Y` never falls through to the next list. The key, its hint and the mark on the button all read it. `Enter` never does either. When the selected row leaves by itself, `dockPlace` says the cursor `moved`, and the next key only selects the row now under it, so a key never acts on a row that took another's place. A move that removes its own row selects the one beside it (`dock/useRowLeft.ts`). Edits to a proposal go through `useProposalDraft`, which saves them, keeps one the server refused, and drops them once the agent proposes something new.
- **Chat actions.** `chat-actions/useChatActions.ts` lists what a chat can take, for the pop-up and the search. The conditions and the words of the remove question come from `packages/shared`. A page that needs a second list is in `PAGES` (`chat-actions/ChatActions.tsx`), so it opens from the pop-up, where `Esc` goes back, or on its own.
- **Chat list.** `sidebar/chat-groups.ts` makes the groups for the list and the search. A row is a `Need` (`packages/shared/src/needs-you/listed-needs.ts`): a chat, linked work, or something else that needs the owner. "Needs you" follows `/api/needs/events` and keeps the server's order. Until that answers, it shows the dashboard's waiting chats. Project groups come from `projects/listed-projects.ts` and a moved row from `sections/row-change.ts`, both in `packages/shared/src` and shared with the web app. `sidebar/list-rows.ts` lists what the cursor can stop on, folded names included.
- **Opening work.** `links/useOpenTarget.ts` decides where a ticket, todo, event or pull request opens, for the search, Details and "Needs you".
- **Several chats.** The store's `picked` holds the selection. `packages/shared/src/chats/bulk-actions.ts` says what a selection can take and words the remove question, for both clients. `bulk-actions/` runs it. `sidebar/useOpenActions.ts` decides once, when a menu opens, between the selection's (`bulk-actions`) and one chat's (`chat-actions`). A menu never changes to other chats while it's open: it goes on with the ones still there, and with none left it goes away and the next key does nothing else.
- **Alerts.** `alerts/useAlerts.ts` follows `/api/push/notices` with `terminal=1`. The server (`push/telling.ts`) sends a notice to the terminal in front. With none in front, it goes to the newest that has reported focus, which can ring, and to the newest that hasn't, which may be the one you're looking at and never rings. It sends one only when no app, browser or linked desktop shows it, so the terminal never decides that itself. It reports which chat is in view only once the terminal has reported focus, because one that never does would hold back the phone's alerts forever. That report lasts as long as the terminal's stream: the server drops it when the stream closes, and the terminal sends it again when the stream is back. `ring` in the app context is the only way out to the terminal: `alerts/ring.ts` writes the bell and lets OpenTUI pick OSC 9, 777 or 99. Tests pass their own `ring` and read what it was given.
- **Read replies.** `screen/useSeen.ts` marks the open chat's reply as read while the terminal is in front. In a terminal that never reports focus, it waits for a key, click or scroll after the reply. A first report that focus was lost means it was in front until then.
- **Window choices.** `screen/keep-choices.ts` saves the alerts switch, the folded groups and whether you hid the chat list in `~/.config/visor/chat-window.json`. The switch is one for the whole computer, so every window watches the file and follows it. A window writes only what changed, for folds the one group. Hiding the list counts only where it fits beside the chat.
- **Chats that go away.** After removing or archiving chats, call `chatsGone` in `screen/store.ts`. It leaves the open chat if it was one of them, and keeps a pop-up or todo the person opened meanwhile.
- **Details.** `details/DetailsTab.tsx` puts the sections in the web app's order, and each file in `facts/` turns one part of the snapshot into `PanelRow`s. Long text opens in `facts/Reader.tsx`, which finds it again in the live snapshot through `facts/readable.ts`.
- **Search.** `palette/Palette.tsx` filters chats, projects and commands itself. `palette/useFoundRows.tsx` asks the server for archived chats, tickets and pull requests, whose rows skip that filter because the server already matched them. The rows' words come from `packages/shared/src/palette/palette-entries.ts`, which the web app's search uses too. Every server search goes through `backend/useSearch.ts`, which keeps the last rows on screen until the next answer and marks them with `isPlaceholderData`. Pass that on as `isOld`, so a row can't be picked while it's old.
- **Turns.** `packages/shared/src/transcript/conversation-turns.ts` says what counts as a turn, for the web app's outline and for `transcript/useTurns.ts`. A move whose key is one character twice, like `]]`, waits for the second press (`keys/keys.tsx`).
- **Before the worktree.** `packages/shared/src/chats/before-worktree.ts` says when a chat's project and runtime can change. `facts/useWorkspaceRows.tsx` makes those rows open the pickers in `facts/WorkspacePickers.tsx`.
- **Starting a split.** The server puts `start` on each instance's answer when it can't take a part, and `heldStart` in `packages/shared/src/workflow/held-start.ts` turns that into the reason the whole split waits, in both clients.
- **Opening links.** `useOpenLink` (`packages/cli-shared/src/navigation/useOpenLink.ts`) opens a pull request in the `github-pr-detail` view, a ticket in the build's own Jira view (`jira.view` in its definition), and anything else through `useBrowse`. `app/ViewPage.tsx` draws the view over the chat, which stays mounted, so backing out leaves the draft and the scroll where they were. Tests swap in `app/screens.fixture.tsx` where only the way there and back matters. `useBrowse` is beside it in `useBrowse.ts`. `chats.browse` puts an app path on the backend's own origin, takes only `http` and `https` links otherwise, and never carries the terminal's session, so the browser needs its own sign-in. The fixture backend records the link and opens nothing.
- **Git.** `git/useGit.ts` holds the Changes and History tabs' state and posts to the same `/api/git` routes as the web app. `runsDirectly` in `packages/shared/src/git/action-words.ts` says which actions skip the preview. The preview pop-up opens before the server answers, so keys pressed meanwhile can't reach the chat, and it always starts on Cancel. Actions run one at a time, because Git locks its index. They are mutations in the query client, so a chat you come back to still knows what runs. `git/useChatToast.ts` names the chat in a notice when another one is open. What a file, hunk, commit, branch or tag can take, and its words, come from `change-offers.ts`, `graph-offers.ts` and `graph-drops.ts` in `packages/shared/src/git`, which the web app uses too. `GIT_READS` in `backend/query-keys.ts` names the queries an action refreshes. When the checkout changed since the preview, the pop-up offers Retry, and when the server wants a preview first, it shows one. `hunks/HunkView.tsx` is a separate view from `details/DiffView.tsx`, because the diff compares with the last commit and a hunk belongs to one side of the index.
- **What goes with a message.** A quote and diff comments live in the store's `attached` slice (`drafts/attached.ts`), per chat. `screen/outgoing.ts` takes them with a message and gives them back when it's refused, and `screen/keep-drafts.ts` saves them with the drafts, along with which chat a side chat came from. `packages/shared/src/code/feedback.ts` writes them into the message for the terminal and the web app, which each pass the language lookup their highlighter has. A message can carry all of it or only the comments, which is how sending now and sending a review leave the message box alone.
- **Comment threads.** `packages/shared/src/comment-threads` says which comments and replies a folder has, which can be answered, which are open and where each goes in a diff, for the web app and the terminal. The agent's comments come with the dashboard. Sent ones are the client's own: the store's `sent` slice (`drafts/sent.ts`), per folder and saved with the drafts. `threads/useDiffCards.ts` turns them into the cards a diff shows, each with its list of moves. A reply added to the next message waits in the open chat's `attached` slice, also when the thread is another chat's, as in the web app, and `threads/useWaitingReplies.ts` puts it on its thread.
- **Viewed files.** `packages/shared/src/git/viewed-files.ts` says which version of a file's change a mark belongs to and how many marks are kept, for the web app and the terminal. Each client keeps its own marks: the store's `viewed` slice (`screen/viewed-state.ts`) is saved with the drafts. `patchFiles` and `useCommitFiles` give each file its `fingerprint`, and one without a fingerprint can't be marked. `viewed/useViewed.ts` has the count and the move for the diff and Changes.
- **Diff lines.** `review/diff-lines.ts` lists a patch's lines in the order OpenTUI's `diff` draws them, so a screen row leads back to a line. OpenTUI can't draw anything between a diff's lines, so `review/patch-pieces.ts` cuts the patch after each line with a card and `review/diff-window.ts` counts rows across the pieces. OpenTUI drops line colors when the patch changes, so `review/useDiffCursor.ts` paints them after every render.
- **Cards.** `cards/cards.ts` picks the messages and tool calls that show as a card, such as a failed hand-off or an artifact. `cards/useOpenCard.ts` opens them, in the terminal or through `useBrowse`.
- **Older messages.** `conversation/useEarlierMessages.ts` reads a page at a time, like the web app, and `transcript/EarlierMessages.tsx` holds the reader's place with the scroll box's `anchor` while a page is added above.
- **New chats.** `drafts/setup.ts` holds where an unsent chat will run, its links and its model, in the store beside its text, and `screen/keep-drafts.ts` saves both. `screen/enter-chat.ts` decides whether a chat that just started opens or only shows a notice, for side chats too. The rules for both, and the request they make, are in `packages/shared/src/chats/chat-place.ts`, which the web app's new chat page uses too. `packages/shared/src/vms/runs-in.ts` has the rules for running in a VM.
- **Linking.** `link-picker/LinkSearch.tsx` is the one search for linking work, used for an open chat, a new chat and a todo. Each gives it an offer and what's linked now. A todo or event keeps its own links, so `planning/usePlanning.ts` writes to the event and `work/useLinkTodoChat.ts` to the todo.
- **Work.** `work/WorkPicker.tsx` lists tickets and todos. Todo writes go one at a time through `work/useTodoWrites.ts`, each against the newest revision in the dashboard. Text for a todo is written in the message box, like the text of a split's part, and the pop-up opens again afterwards.
- **Other instances.** `runs/useOpenThere.ts` signs in on the linked instance and opens the page in the browser. The address it opens carries a one-time claim, so never log it.
- **Pop-ups.** Chat keeps its own open pop-up in its store, so its keys, focus and drafts know about it, and hands it the window's keys through `ChatPopups` (`keys/keys.tsx`).
- **Keys.** `keys/useChatKeys.ts` is the only keyboard listener. It handles the window's own keys, then gives the rest to whichever pane has focus. A key pressed while the store has an `overlay` goes no further, so when what the pop-up was about is gone, the key only closes it.
- **Moves.** What a person can do in a pane is one list of `PaneMove` (`navigation/moves.ts`): a key, a label and what it runs. The pane passes a function from the store's state to `usePaneMoves`. The key handler calls it on each press and the hint bar calls it on each draw, so both follow the same row. To add a move, put it in that list, and only when it applies now. Without a label the key works but has no hint. Without `run` it is a hint for keys handled elsewhere, such as `j/k`. Buttons and menus take the same objects. Pick one out by its `id`, never by its key.
  - A row's moves: `DockRow.moves` in each dock list's hook, `transcript/useRowMoves.ts`, `git/git-moves.ts`, `git/commit-moves.ts` and `hunks/hunk-moves.ts`.
  - A pane's moves: `window/PanelList.tsx`, `details/DiffView.tsx`, `hunks/HunkView.tsx`, `sidebar/ChatList.tsx` and `conversation/useConversationKeys.ts`, whose moves work in every pane of a chat.
  - The leader menu and the palette both list the `Command`s of `keys/leader.ts`. The palette adds those of `chat-actions/useChatActions.ts`, minus any with an `id` it already has.
  - The message box is a text field with its own keys, so `conversation/conversation-hints.ts` and `start/StartComposer.tsx` write its hints. What it does with attachments is a list of moves in `composer/useComposerKeys.ts`, which both put among theirs.
- **Focus.** Every change to the store passes `landing` (`screen/landing.ts`), so the focused pane is always one on screen. Focus that would land elsewhere goes to the message box, or to the conversation while a council member is open. It also goes to the conversation when `Enter` in the box would do something (a draft, a question or an editor), so a key meant for a row that just left can't send or allow anything. The store works out the side panels from the window's size, and `useDrawn` tells it which other panes there are. A new pane, or a new reason to hide one, belongs in `isDrawn`.
- **Ctrl-C and stopping.** `conversation/interrupt.ts` decides the one thing `Ctrl-C` does now, for the key and its hint. It cancels an editor only from the editor itself, so a half-written text stays while you close a diff or stop a reply. `stopAction` there says what can be stopped, for `Ctrl-C` and `/stop`.
- **Editors.** Whatever opens an editor passes `back`, the place to return to. An editor that finishes while the person is in another pane or a pop-up closes without moving them.
- **Clicks.** OpenTUI has no click event and reports every click on text as a drag. Use `press` (`components/press.ts`) on `onMouseUp`, and `rightPress` on `onMouseDown` for a right-click.
- **Tests.** `openChat` (`app/chat-driver.fixture.tsx`) runs the whole window against a fixture backend with real keys and clicks, on top of `openShell` (`packages/cli-shared/src/app/shell-driver.fixture.tsx`), which drives any view.

## Pages

A section other than chat is a `Page` (`packages/cli-shared/src/page`). Home, the Chat section's list, GitHub, Worktrees, AI usage and Tools are built this way.

- **Layout.** `Page.tsx` draws one item, or a list with the picked item beside it. A list is for a page that would otherwise need a menu before each screen. The list takes a third of the page and the item the rest. Below 100 columns they take turns. `Ctrl-E` hides the list. An item's `links` each have a key. A page of rows with no list is a `RowsPage`, or a `TextColumn` when it needs more than that, which stops at 100 columns so a row's two ends stay close.
- **Headings.** `groupRows` (`page/groups.tsx`) draws every heading: an icon and a bold label in the group's color, a blank line under it, two above it, and its rows indented. A section's own icon and color come from `headingOf` (`app/sections.ts`).
- **Rows.** Lists and items both draw `PageRow`s (`rows.ts`) through `RowList.tsx`. A row with `inside` or `rows` folds, one with `run` opens something, and one with neither is only text the cursor skips. `l` opens the lit fold or closes it, and `h` closes one you opened, also from a row inside it. A row with both runs on `Enter` or a click, and a click on its right end folds it. When the lit row goes away, its neighbour is lit (`useLitId`), and acting on a row picks it, so it stays lit when the list reorders.
- **Moves.** A row's `moves` are its own, and an item's `acts` work from the list too. The key handler and the hints read the same lists, as in chat.
- **Shortcuts.** `pageMoves` (`page/store.ts`) is the one list the key handler, the hints and the `Space` list read. `shortcuts/useShortcuts.tsx` takes `Space`, `?` and `Ctrl-P` for the shell, and for a page opened over a chat, where `Ctrl-P` is chat's own search. A section's `key` works on the rail and after `Space`. When a page uses the same key, the `Space` list goes to the section and shows the page's key only as a reminder. Each key is drawn before the next one is heard (`navigation/end-key.ts`), so keys typed fast act on what you'd see. A text field holds the input lock (`input-lock/store.ts`) while you type, or it would lose its spaces.
- **What a page remembers.** Each entry of the navigation stack has its own `page/store.ts`: the lit row, open folds, the tab and the focused side. Going back finds the page as you left it. Whether you hid the list outlives the page, in `~/.config/visor/pages.json` (`page/kept-list.ts`).
- **Pop-ups.** `showPopup` (`popup/page-popups.tsx`) opens one over any page. Build them from `popup/Picker.tsx`, or `popup/Ask.tsx` for a question. Give a long list's items a `group`, which draws a heading with space above it. While one is open, `useViewKeyboard` gives the page no keys. A `Picker` opens on its list and `/` searches it. Pass `searching` when `/` is what opened it, and `field` instead of `search` for text it can't do without, such as a name.
- **Tools.** `features/tools/client.ts` holds every call that lists or stops a process, reads or upgrades packages, or installs. Tests pass `toolsFixture`, so none can touch this computer. A fresh install and an upgrade run as the page's one job, a mutation (`views/tools/job/job.ts`) that keeps going when you leave the page.
- **Home.** Each group is a hook that reads what its section reads, under the same query key, so a pull request or worktree is never fetched twice (`views/home`). A CLI with a `jira` in its definition adds its tickets to "Needs you".
- **AI usage.** Reads through `features/ai-usage/client.ts`, given in the same way. All its rows are text, so there is nothing to move between.
- **GitHub.** `features/github/client.ts` holds every `gh` call a view makes, and views reach it only through `useGithubQueries` and `useApp().github`. Tests pass `githubFixture` instead, so none can reach GitHub. Merging sends the commit the page showed, so GitHub refuses if the branch moved.

## Setup

`setup/gate/SetupGate.tsx` stands in front of the shell when `visor` runs without a command. It opens setup while the server's `setupComplete` is false, as the web app does.

- **First start.** `setup/client/client.ts` holds what setup asks of this computer. Without a `backend.log` in the profile it runs `visor durable start` once. It never does in a VM.
- **Shared with the web app.** The steps and their texts are in `packages/shared/src/setup`, with `auth/owner-password.ts` and `jira/jira-setup.ts` beside it. Change a rule or a text there.
- **Steps.** Each is a `StepPage`: rows, and the `onward` rows pinned under them. `useSetupFlow` knows the step you're on and how far you got. Each step keeps its own page store.
- **Secrets.** `popup/HiddenInput.tsx` draws a dot for each character. Give a `Picker` a `field` with `hidden`.
- **Sign-ins.** The server has no event for a sign-in that moves on in the browser, so `useLogins` asks on a timer while one waits.
- **Tests.** `openSetup` (`setup/frame/setup-driver.fixture.ts`) runs setup against a backend that keeps what you save.

## Machine interfaces

Visor invokes these subcommands with stable arguments and JSON shapes:

- `visor capabilities` (see [above](#capabilities))
- `visor managed <command>` for worktree prep and dev servers via the provider claiming `sourceRepo` or `workspace` ([managed contract](managed-protocol.md)). Agents may run `visor managed restart` on their own workspace ([managed service recovery](managed-protocol.md#managed-service-recovery)).
- `visor vm <list|create|start|stop|restart|rebuild|remove|fetch|ports|logins|desktop|exec>` drives [devvm](https://devvm.dev) VMs, one for each folder, which either mount it at the same path or work on their own copy (`create` with `clone`) ([`vm-protocol.ts`](../../packages/shared/src/vms/vm-protocol.ts), `packages/cli-shared/src/vms`). It reads its request as JSON from stdin or one argument, and answers with the managed JSON reply. `exec` runs argv over devvm's ssh entry under a [heartbeat supervisor](managed-protocol.md#vm-mode) and exits with its status. The bash of chats whose workspace runtime is a VM goes through it (`apps/app/src/server/vms/execution.ts`). `desktop` runs `devvm desktop --no-open` with `DEVVM_MESSAGES=names`, and prints one reply with the loopback port and VNC password once devvm's relay listens. It serves until its stdin closes, a signal comes or the VM stops. The server keeps one per VM and stops it with the VM.
- `visor --ai-usage-json` for sanitized provider account limits ([usage protocol v4](../../apps/cli/USAGE-PROTOCOL.md))
- `visor durable <start|status|stop|share|unshare|instances|usage>` for backend control and JSON output, and `visor durable appearance [--theme ID]` for JSON appearance output
- `visor durable launch` joins the backend or starts it, and prints `{ origin, claim, expiresAt, started }` for the Mac and Windows apps. `started` is false when it joined. The claim is a one-time sign-in, so never log it.
- `visor durable at-login <on|off>` starts the backend when you log in, for the terminal download only
- `visor durable session` prints `{ origin, claim }` for `visor chat`. The claim comes over the control socket, works once and signs the terminal in as the owner, so never log it (see [Chat](#chat)).
- `visor durable mcp token <create NAME [--tier TIER]|list|revoke NAME> [--json]` and `visor durable mcp status [--json]` for the owner's MCP clients over the control socket. `visor mcp` forwards to these and adds `connect`, which writes an agent's own config ([Visor's MCP server](mcp.md#other-agents))
- `visor deploy-json` for Deploy tab planning and dispatch when `deployJson` is defined (schemas in `packages/shared/src/cli/deploy.ts`)
- `visor skill <status|setup|remove|show>` for checking, installing, updating, removing, and printing bundled skills in `~/.agents/skills` (or `--project` / `--dir`, with `--json` for Setup and Settings; external CLIs contribute extra skills via `skills` on `runVisor`). Each install records its bundle version, the commit time of the last change to `apps/app/desktop/skills`, in `.visor-skill.json`, so a copy a newer `visor` installed reads as current and an older `visor` leaves it alone

Workflow agents cannot deploy. `visorDeploys` (`apps/app/src/server/workflow/command-analysis.ts`) blocks `deploy` or `deploy-json` as the first argument after:

- `visor` at any path, or this checkout's launcher, entry, or `dev` script
- `VISOR_CLI_PATH` by path, filename (case-insensitive on macOS), symlink, or PATH lookup
- Any JS/TS file invoked directly or via `bun`, `bunx`, `npx`, `node`, or `tsx`

A renamed copy of the file, a runner flag taking a value before the script (`node -r ./shim.js src/index.js deploy`), or a variable holding `deploy` for a non-visor binary bypass this check. `gh` and API workflow dispatches are blocked separately.

## AI usage

`visor usage` matches the app's Usage page. Anthropic limits are account-wide, so the CLI caches the last good response in `~/.cache/visor/anthropic-usage.json` (respecting `XDG_CACHE_HOME`) for 1 minute. On HTTP 429 it backs off 1, 2, 4, up to 15 minutes and shows the cached values. Other providers use `pi-usage` (`packages/cli-shared/src/features/ai-usage/pi-usage`).

## Shared implementation

`@visor/cli-shared` provides the OpenTUI UI, config, usage, repo commands, and managed workspaces for [`visor`](../../apps/cli/README.md) and external visors.

- Uses `tsconfig.json` paths (`@visor/cli-shared/*` -> `src/*`) with no `exports` map; the app never imports it.
- External visor exports across `@visor/cli-shared`, `@visor/shared`, `@visor/brand`, and `@visor/testing` are listed in `.fallowrc.jsonc` (`ignoreExports`) and guarded by `tooling/outside-visor-surface.test.ts`.
- `bun bin/visor.ts` runs from source via `runVisor`; `genericProvider` lives in `packages/cli-shared/src/managed/generic-provider.ts`.
- Managed schemas live in [`packages/shared/src/cli/managed-protocol.ts`](../../packages/shared/src/cli/managed-protocol.ts), with implementation under `src/managed/{workspaces,vms,proxy,docker}`. Providers needing fixed proxy names declare `hosts` instead of branching on names.
- State lives under `$XDG_CONFIG_HOME/visor` (default `~/.config/visor`) in one directory per visor id, never in the app's `config.json`. All visors share `managed-ports.json` and `managed-proxy/` there; usage caches live in `$XDG_CACHE_HOME/visor`.

### Checks

Run `bun test apps/cli/ packages/cli-shared/ --parallel=4`, `bun run typecheck`, `bun run lint`, and `bun run cli:compiler` from the repo root so the credential-isolating preload applies.

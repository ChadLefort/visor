# iOS app

Planned 2026-11-18 and built since 2026-11-20. [Where it stands](#where-it-stands) says what's built and where it differs from this plan.

Visor has a native iPhone app in SwiftUI, for iOS 27 and later only, built with Xcode 27.2. It's a window onto the same backend as the desktop app and the phone PWA, and it never runs agents itself. The screens are on the [Visor iOS design canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf), which is the visual reference for everything below.

## Where it stands

Built in `apps/ios`:

- Sign-in, with in-app QR scanning for an Add a phone code.
- Home, with Sentinel's greeting typed out, the weather, and the cards Customize Home arranges: Needs you, Today, Todos, Working, Weather (now, the hours or the days), Clock, a Beszel server and the busiest containers. They're the web's `homeCards` setting, so the desktop's Home follows the phone's order. `VisorKit/Models/Home.swift` ports `home-grid.ts`. Home's toolbar has the sidebar button, Go to and a "…" menu with Customize Home and the usage, which opens the usage sheet.
- The tab bar. Home comes first, then three places the owner picks, Chats, Work and Terminal to begin with. Each tab keeps its own stack. Sentinel's round button sits beside it, reading "Ask Visor". A tap opens the new chat composer over the tab shown with the keyboard up, with its model and folder chips, attachments and dictation. Sending starts the chat and opens it on that tab, and a tap outside the composer or a swipe down puts it away, keeping what was typed. Holding the button opens Sentinel listening, and letting go sends what was said. VoiceOver offers Type and Talk, and Talk listens until a pause, as the Action button does. With Hands-free on, holding opens Sentinel hands-free. A system tab can't report a long press, so `Sentinel/SentinelButton.swift` draws the button over the iOS 27 `.prominent` tab. That tab still holds the slot, since the bar stretches across it without one, and VoiceOver skips it. Chats' New chat and Go to's New chat open the same composer. On Home, what's running sits above the tab bar, lined up with its edges: one run with Stop, or the latest of several with a count that opens them all. A conversation, a terminal and the editor hide the tab bar and Sentinel's button for their own bars.
- The slide-out, from Home's sidebar button or a swipe from the left edge of any tab's first screen. It has the Visor switcher and how many things need the owner and how many run, which open Needs you and Work, then a divider and the places that aren't tabs, with a count where the app already has one, and pinned conversations under their own heading. The places follow the web's rail as Settings, Sidebar arranges it, split by its dividers. `VisorKit/Models/Rail.swift` ports `railGroups`, and `packages/shared/src/rail.fixtures.json` holds both to the same cases. Terminal has no web view, so it goes just after Code.
- Settings, Navigation picks and orders the tabs, and swaps a place from the slide-out into the last tab. `Places.swift` keeps the picks under the `tabPlaces` default. The slide-out's order and which views are on come from the web. A view turned off there stays off in both.
- The slide-out draws each place with its tinted tile, as Settings does, and marks the open one with a panel behind its row. The tab bar and Go to keep plain glyphs in the muted text colour, as on the web, with the open one in the accent.
- Links: a link to a place that's a tab selects that tab. Anything else, like a conversation from a notification, opens on the tab shown, in place of what that tab had open. `AppModel.show` decides.
- Switching to a linked instance shows the whole app for it, as the web's switcher does, with the way back in Home's title.
- A long press on any conversation offers Pin, Snooze, Archive, Rename, Copy, Stop and Remove, as the web's row menu does.
- The command palette, Go to, from every screen's toolbar, ⌘K and `visor://search`.
- Conversations: the composer, a slim field that opens into a glass card, then attachments, `/` commands, `@` mentions, tool batches and their sheets, the checklist, Agents and Runs panels, subagent sheets, `/btw`, earlier messages, queued messages, and ticket details. A question from the agent takes the composer's place with its options and a field for your own answer, and the replies it suggests sit above the composer.
- Replies type out a letter at a time at the web's even pace, with the accent block cursor after the newest letter, which blinks out before the stored message takes over. A reply already streaming when the chat opened shows whole and types only what follows, and Reduce Motion shows it all at once. `VisorKit/Conversation/TypingUnits.swift`, `Reveal.swift` and `LiveReplies.swift` port `typing-units.ts`, `useRevealedText.ts` and `useLiveReplies.ts`, and the TypeScript and Swift tests both read `typing.fixtures.json`, which holds each case's units and its typing frame by frame. Before any of a reply shows, its row reads "Visor thinking", or "retrying" while a failed request waits, with the web's shimmer, the streaming dot and the elapsed time.
- Media in conversations: pictures sent with a message or brought back by a tool, and pictures on the Mac a reply points at, open full screen to zoom, copy or share. Attached files open in the app's own viewers in the theme's colours: audio in a player, video, PDFs, and text in the code font. Voice notes play with their waveform and words. Replies draw Markdown as the web spaces it, with hanging-indent lists.
- Work, the board of tickets by stage.
- Todos, grouped as the web groups them, completed with a tap and edited or started from their sheet.
- Calendar, an agenda of Visor's, Home Assistant's and Google's events, with Visor's own to add, change and delete.
- Code: folders and worktrees, each with what changed on top and then its files as the web's tree lays them out (`VisorKit/Models/FileTree.swift`, which `packages/editor/src/tree/file-tree.fixtures.json` holds to the web's `@pierre/trees`). Folders open and close in place and stay as they were left, a folder with changes inside shows a dot, and a search opens the folders its matches are in. A file opens in the web's own editor in a web view under the app's bar (`Code/EditorWebView.swift`), signed in with the app's cookie. The app opens it with `?phone=true`, so the page leaves out its own toolbar from the first paint, and lets the app run its commands (`apps/app/src/web/commands/phone-host.ts`). The page leaves out its tab row and reports the open files (`code/phone-tabs.ts`), and the title becomes a menu of them to switch files, close one or close the others. The bar offers Find file, Search, Comments, and Comment, Explain, Fix, Definition and Save, and the iPhone's edit menu offers Comment, Explain and Fix. Comments are the app's own sheets (`Code/EditorComments.swift`): the page draws only a dot beside the lines each thread starts on and reports the threads (`code/phone-comments.ts`), Comment opens a composer on the selected lines, and so does dragging a finger down the line numbers, and a dot or the Comments list opens a thread to reply, resolve or dismiss. The page writes each message as the web would and the app posts it. The web view keeps the page's storage across launches, so open files and sent comments stay as the web keeps them, until signing out clears it. The app's plain file view, with its diff and editing, stays under Actions for a Visor without the phone host.
- A conversation's changes (`Changes`): the web's own coloured diff, in the same web view under the app's bar. `Conversation/DiffScreen.swift` opens `/changes/<key>?phone=true`, which `diff/PhoneChanges.tsx` draws. The title is a menu of the changed files with the lines each added and removed. More picks the comparison, the working tree, against main or against its base, and reads it again. Comments use the editor's sheets. The page marks the lines that have threads and reports them (`diff/phone-diff.ts`). Picking line numbers on either side opens the composer on those lines, and a marker or the Comments list opens a thread.
- Jira and GitHub: the board, its columns side by side with cards dragged between them or moved from their menu, issues with moves, assignees, comments and Start, and pull requests with checks, runs, logs, re-runs and files changed. Diffs are coloured by the server's `/api/code/highlight`, which answers compact runs with an ETag.
- Servers: Beszel's systems, and each one's CPU, memory and network over a range with its containers.
- The terminal: Visor's shells and Rex's terminals through `/api/rex` (see [ios-terminal.md](ios-terminal.md)), with Nerd Font glyphs, a floating glass bar, a movable d-pad and a snippets panel.
- Linked instances: their items in Chats, the slide-out's switcher and Needs you, each opened on its own Visor through a linked sign-in.
- Sentinel listens while the owner holds its button, or hands-free. The switch is on Sentinel's screen and in Settings, Action button, and holding is the default. Held, letting go sends what was said, and holding while Visor answers cuts it off. Hands-free, a pause ends the owner's turn, talking over Visor cuts it off, and ten quiet seconds put it to rest.
- One voice-processing audio engine listens and speaks, so its echo canceller keeps Visor from hearing itself. Some phones get no sound from the mic with it on, so with no sound in the first second the engine listens without it. Sentinel then ignores what it hears while it speaks, and hands-free it drops anything that repeats its reply or the owner's last words.
- Ask Visor from the Action button (`QuickAsk.swift`): it listens without opening the app and answers out loud, with Sentinel's bars in the Dynamic Island. A tap on the island opens Sentinel. The Action button fires only on a press and hold, so Talk to Visor, which opens Sentinel, is a separate control.
- Ticket details read Jira's rich text as Markdown, open the ticket in Jira and its pull request on GitHub, and list linked tickets, pull requests and pages. The context sheet shows what fills the window, as the web's context ring does.
- Connection trouble in plain words (`VisorKit/Client/ConnectionFailure.swift`): the phone is offline, Visor can't be reached (with a reminder to check the VPN for a private address), its certificate isn't trusted, or Visor had a problem. Home and conversations keep what they last showed under a banner saying what's wrong, when they try again and how old it is, with Try now. The app watches the phone's network and retries at once when it comes back or a VPN connects.
- Loading: a screen with nothing to show yet draws its own rows as breathing placeholders (`Theme/Ghost.swift`), as the web's skeletons do, and Sentinel scans where there's no layout yet, like connecting at launch (`Sentinel/SentinelLoading.swift`). Both hold still with Reduce Motion.
- Settings, the Live Activity, the Needs you and Working widgets, the controls, and notifications with Approve, Reply and Stop.
- Share into Visor (`VisorShare`, a share extension): a link, up to 6 pictures, text, or up to 10 files from any app start a chat, with the project and model the new chat composer offers. A link or text can be added as a todo instead. The extension runs without the app. The app leaves its server in the app group's defaults and a copy of the session cookie in the Keychain under the app group (`VisorKit/Sharing/SharedSession.swift`) each time it signs in, through `SavedSession`, and clears both when the owner signs out. A copy it can't keep leaves the app signed in and says so, and the extension stays signed out until the next sign-in. The password stays the app's own. Pictures shrink to 2048 pixels on the long side as they're read (`VisorKit/Models/ShrunkPicture.swift`), and files upload from a body written to disk a piece at a time (`VisorClient.upload`), so a large one never sits in the extension's memory. A conversation's composer sends its pictures and files the same way. `SharedContent.swift` turns what was shared into the chat's message, its linked issue or pull request, and the todo. A share extension can't open the app, so the sheet says the chat started and the owner opens it from Chats or a notification.
- Siri and Spotlight: what needs you, starting a chat, checking and approving a ticket by voice, and conversations, pull requests and todos in Spotlight. See [Siri and Spotlight](#siri-and-spotlight).

Where it differs from the plan below:

- **iOS 27.0, not 27.1.** The 27.1 simulator runtime runs only the iPhone Duo, so the deployment target is 27.0 and the Duo's own layouts wait.
- **Hand-written wire types.** `VisorKit` decodes only the fields it reads, every new field optional and unknown enum values kept. Captured `bun run dev:demo` answers in `VisorKit/Tests/VisorKitTests/Fixtures` keep them honest. `bun run ios:fixtures <demo origin>` captures them again from a demo started with `--port 0`. It can't capture `code-highlight.json` or `conversation.sse`, since no single route answers either. `check:generated` checks the committed captures, `conversation.sse` included, against the server's schemas. A rule both clients run keeps its `*.fixtures.json` beside it, and both test suites read it. `packages/shared/shared-fixtures.json` lists those fixtures. Swift's `sharedFixture` reads only what's listed, and a change to a listed fixture runs the Swift tests. `tooling/ios-contract.ts` writes what the app shares with the web app: the tool catalog, the Sentinel mark, the themes, the provider marks, JetBrains Mono, and the server's limits and patterns the app copies, like a todo's longest title or which GitHub addresses are pictures. `check:generated` keeps them current. There is no OpenAPI document.
- **Linked instances need the group's certificate.** A linked instance's address uses Visor's group CA. The phone trusts it once the CA from Add a phone is installed, or when the app was paired with it.
- **Older Visors lack some routes.** On a Visor built before the editor's phone host, `/api/rex` and `/api/code/highlight`, the editor shows the web's own toolbar and comments and the app's bar offers only Actions, Terminals says Rex can't be reached, and diffs stay plain. The other way round, an app built before the title menu shows no open files, since the page hides its tab row in any app.
- **Only a phone can prove some of it:** Siri by voice, the share extension's memory limit with a large photo or file, the Keychain group on a signed build, the echo canceller and talking over Visor, the Action button's background intent and how often the island updates, and signing in to a real linked instance.
- **APNs needs the owner's key.** The app registers its device and Live Activity tokens. The server needs a `.p8` key, its Key ID and the Team ID, entered in Settings, Notifications, before it can send.

## Working on it

Open `apps/ios/Visor.xcodeproj` in Xcode 27.2. Put your team in a git-ignored `apps/ios/Local.xcconfig` (`VISOR_DEVELOPMENT_TEAM = …`) before running on a phone. The project uses folders Xcode keeps in sync, so a new file in `Visor`, `VisorWidgets`, `VisorShare` or `Shared` joins its target without editing the project. `Shared` builds into the app, the widget extension and the share extension, which leaves out the intents, the activities and their views, `Bars` and `SentinelMark`.

A debug build started with `-VisorServer http://127.0.0.1:3142` signs in to `bun run dev:demo` on its own, and `-VisorOpen visor://chat/TEST-428` opens a screen, for screenshots without tapping. `-VisorOffline YES` says the phone is offline, which the simulator can't be. `-VisorHold 600` holds every request but the session back that many seconds, so each screen shows its loading ghost, and `-VisorHoldLaunch YES` holds the session too, for Sentinel's connecting screen. `-VisorActivityDemo working`, `chat`, `many`, `crowd` (five runs for three rows) or `needs` shows stand-in runs in the Live Activity, and with `-VisorStandByDemo YES` the app draws their StandBy layout full screen on its side, since the simulator has no StandBy. The UI tests in `apps/ios/VisorUITests` run against the demo, one class per feature, like `HomeTests`, `ConversationTests` and `JiraTests`, all built on `DemoTestCase`. Each environment variable goes to xcodebuild with `TEST_RUNNER_` in front: `TEST_RUNNER_VISOR_SERVER` names another Visor, and `TEST_RUNNER_VISOR_WRITABLE_DEMO=1` says that demo is the tests' own, so the tests that write run too. `ScreenshotWalk` is a tool, not a test. It runs only with `TEST_RUNNER_VISOR_SHOTS` set to a folder, and walks the screens the tests don't reach. Every test saves its screenshots in that folder too. The editor tests open `src/banner.ts` in the worktree the demo makes for TEST-431, waiting for the demo to list it. The share tests drive Safari's and Photos' share sheets into the extension, so open a page first with `xcrun simctl openurl`, and add a photo with `xcrun simctl addmedia`. `OnDevice` runs only on a phone, against its owner's own Visor. Keep Xcode's derived data outside the checkout while the demo runs, or its dev server reloads on every build.

| Command                | Does                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `bun run swift:format` | Formats the Swift with Xcode's swift-format and `apps/ios/.swift-format`           |
| `bun run test:swift`   | Runs VisorKit's tests on this Mac                                                  |
| `bun run check`        | Checks Swift formatting and swift-format's lint rules beside the TypeScript checks |

The commit hook formats staged Swift files, and `bun run test:affected` runs the Swift tests when `apps/ios` or what it shares changed. On a machine without Xcode the Swift parts say they skipped.

## What the first release does

| Area                   | In the first release                                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home                   | Sentinel greeting, the Needs you count and card, Start and Approve from a row, Sentinel's button to start a chat                                                                                                                                                                                       |
| Chats                  | The list (Needs you, recent, snoozed, archived), swipe to snooze or archive, search                                                                                                                                                                                                                    |
| Conversation           | Live messages and tool batches, the tool call sheet, the composer with images and files, `/` commands, `@` mentions, suggested replies, Approve, Stop, Auto or Manual, the checklist and Agents panel, subagent sheets, `/btw` side chats, ticket details, the Runs panel read-only with Open and Stop |
| Sentinel               | Full screen voice in the frame's phases (listening, thinking, speaking) on the day's voice chat                                                                                                                                                                                                        |
| Action button and Siri | A Talk to Visor control for the Action button, Control Center and the Lock Screen, and a Siri phrase                                                                                                                                                                                                   |
| Notifications          | Approvals, blockers, questions and finished chats, with Approve, Reply and Stop on the notification                                                                                                                                                                                                    |
| Live Activity          | Every run and chat turn in one activity on the Lock Screen, in StandBy and in the Dynamic Island, staying while a run needs you and ending when nothing runs or waits                                                                                                                                  |
| Settings               | Sign in and out, the server, notifications, voice, default model, workflow mode                                                                                                                                                                                                                        |

Next, in this order: todos, calendar, widgets, then the Work board, the Code view and diffs, and starting runs and councils from the phone. The design canvas already has screens for all of them.

iPhone Duo works from the first release because the app is built on `TabView` and `NavigationSplitView`, which adapt to the open and closed displays. Its own layouts, like chat and details on either side of the fold, come after.

## How the app is built

- **One Xcode project in `apps/ios`.** It isn't part of the Bun workspace and imports nothing from it. It talks to the backend over HTTP only, as `apps/frame/android` does.
- **SwiftUI and the Observation framework, Swift 6 strict concurrency.** No third-party packages unless one saves real work.
- **Three targets.** The app, a widget extension holding the Talk to Visor control and the Live Activity, and a notification content extension if the expanded notification needs more than the system layout.
- **`VisorKit`, a local Swift package** shared by all targets. It holds the API client, the generated wire types, the SSE client, the snapshot patcher and the session store.
- **Liquid Glass on the controls only.** Bars, the tab bar, the composer, menus, sheets. Content stays on Visor's flat One Dark surfaces, using the design system's tokens. The web app keeps its ban on frosted glass.

## Talking to the backend

### Signing in

The phone signs in the way a browser does, with no backend change:

- `POST /api/auth/sign-in/username` with the owner's username and password. The response sets the `visor.session_token` cookie.
- The app keeps the cookie in the Keychain.
- Every request that isn't a GET carries `Origin: <the backend's public origin>`. `request-policy.ts` refuses a POST without it, and so does the LAN proxy.
- Sessions last 30 days and never refresh. When one expires, the app signs in again with the password, which it keeps in the Keychain behind Face ID.

The backend reaches the phone through the LAN proxy with a self-signed certificate. The app accepts either a certificate the phone already trusts, or one it was paired with:

- Settings, Instances gets a **Pair an iPhone** QR code, holding the public origin and the certificate's SHA-256 fingerprint.
- The app scans it and pins that fingerprint in its `URLSession` delegate. Nothing needs installing on the phone.

A device credential, like the frame's `POST /api/frame/pair`, would remove the 30-day sign-in. It isn't needed for the first release.

### Wire types

There is no OpenAPI today. The wire schemas are Zod schemas in `packages/shared/src`, and the web app uses Hono's `hc` client.

- **Emit an OpenAPI document.** A new `tooling/` script writes OpenAPI 3.1 for the routes the app uses, with components from `z.toJSONSchema` on the shared `*Schema` exports. Check that `toJSONSchema` handles the `zod/mini` schemas before relying on it.
- **Generate Swift from it.** `swift-openapi-generator` builds the client and types in `VisorKit`.
- **Keep it in sync.** `bun run check` fails when the emitted document is stale.

### Live updates

Both streams are SSE: `GET /api/events` for the dashboard and `GET /api/tickets/:key/events` for a conversation.

- A conversation stream starts with a whole `snapshot`, then sends `patch` events, with a `ping` every 5 seconds. `packages/shared/src/snapshot-patch.ts` defines the patches.
- **Swift reimplements `applyPatch`.** Text offsets count UTF-16 code units, which Swift's `String.UTF16View` indexes directly.
- **A revision gap means a fresh start.** The client drops its state and reconnects, and the server answers with a new whole snapshot. There's no resume.
- **Reconnects copy `apps/app/src/web/data/event-stream.ts`.** Back off up to 30 seconds, call a stream dead after 15 seconds of silence, and reopen on foreground and on network change.
- **Both patchers run the same fixtures.** A fixture file exported from the TypeScript patch tests runs in the Swift tests too.

### Needs you moves to the server

Today the web client builds Needs you itself in `apps/app/src/web/tickets/needs-you.ts`, from the dashboard, calendar rules, GitHub and Jira reads and alerts.

That merge moves to the server, as a shared function whose rows arrive as `needs` in the dashboard value. The web app, push and the iPhone then read one list. Without it, Swift would copy those rules and drift from them, so this is the first backend change.

### Conversation actions

Every action the first release needs already has a route under `/api/tickets/:key`:

| Action                        | Route            |
| ----------------------------- | ---------------- |
| Send a message                | `POST /messages` |
| Stop                          | `POST /stop`     |
| Approve                       | `POST /approve`  |
| Auto or Manual                | `POST /mode`     |
| Model, thinking level, fast   | `POST /settings` |
| Compact                       | `POST /compact`  |
| Add a checklist item          | `POST /todos`    |
| Link a ticket or pull request | `POST /links`    |
| Rename                        | `POST /title`    |
| Older messages                | `GET /earlier`   |

Elsewhere:

| Action                  | Route                                                               |
| ----------------------- | ------------------------------------------------------------------- |
| New chat                | `POST /api/chats`                                                   |
| `/btw`                  | `POST /api/chats`, with `context` set from the parent conversation  |
| Snooze or archive       | `POST /api/conversations/snooze`, `POST /api/conversations/archive` |
| Mark seen               | `POST /api/conversations/seen`                                      |
| Dismiss a Needs you row | `POST /api/needs/dismissals`                                        |
| Upload a file           | `POST /api/uploads`                                                 |

Details the client needs to get right:

- Images go inline as base64 in the message body, up to 6 of 2 MB each.
- Suggested replies and answers to questions are ordinary messages.
- Slash commands are defined on the client. The Swift composer keeps its own list mirroring `commands.ts`, and each command calls one of the routes above.
- `@` mentions read:
  - `GET /api/models/available`
  - `GET /api/agent-definitions`
  - `GET /api/code/search` for files

### Settings

| Setting           | Route                                                         |
| ----------------- | ------------------------------------------------------------- |
| Settings snapshot | `GET /api/settings`                                           |
| Saving settings   | `PUT /api/settings`, with the revision                        |
| Workflow mode     | `workflowDefaultMode` inside the settings                     |
| Reminder switches | `eventNotifications`, `todoNotifications` inside the settings |
| Models            | `/api/models*`                                                |
| Visor's voice     | `POST /api/speech/voice`                                      |
| Password          | `/api/auth/password*`                                         |

The iPhone's own settings, like the Action button and which notifications to show, live on the phone.

## Voice and the Action button

### Sentinel's request loop

1. The app records with `AVAudioEngine`. Apple's on-device `SpeechAnalyzer` transcribes as you speak, for the listening phase's live text. Whisper, through `POST /api/speech/transcribe`, stays as a setting for when on-device text isn't good enough.
2. The final text goes to a new route, `POST /api/voice/ask`, signed in with the session. It calls the same `voice.ask({ text })` that Home Assistant's keyed route calls in `apps/app/src/server/home-assistant/voice.ts`. So the request lands in the day's voice chat, and the 50-second "still on it" fallback carries over.
3. The reply comes back as `{ speech, listen }`. The phone reads only `speech`.
4. The app speaks it with `POST /api/speech/speak`, then streams the clip from `/api/speech/clips/:id/audio`. When the clip can't be had or played, the phone's own voice says it.
5. Hands-free, Sentinel listens again once it has spoken. Held, it waits for the button.

`voice.ask` is built inside the Home Assistant runtime today. Check that it exists when Home Assistant isn't set up, and move it out of the runtime if it doesn't.

### The control

A `ControlWidget` button runs a `TalkToVisorIntent` that opens the app straight to Sentinel. The owner picks it in iOS Settings, Action Button, Controls, and the same control shows in Control Center and on the Lock Screen. An `AppShortcutsProvider` adds "Talk to Visor" to Siri.

Still to check: whether an `AudioRecordingIntent` can start listening without bringing the app forward. Opening the app works either way.

## Siri and Spotlight

Researched on 2026-11-21 against the iOS 27.2 SDK in Xcode 27.2, Apple's documentation and the WWDC 2026 sessions.

### What iOS 27 offers apps

- **App Intents is the way in.** Siri reaches an app through its App Intents and app entities ([Build intelligent Siri experiences with App Schemas](https://developer.apple.com/videos/play/wwdc2026/240/)).
- **App Schemas.** `@AppIntent(schema:)` and `@AppEntity(schema:)`, which replace assistant schemas, let Siri act on an app's content from plain speech, with no phrases. iOS 27 adds domains for audio, calendar, clock, mail, maps, messages, notes, phone and reminders, plus `.system.open` and `.system.searchInApp`. None of them models a ticket moving through stages, and a domain makes Xcode require its sibling schemas, so Visor adopts none. Todos could become `.reminders` later.
- **Spotlight's semantic index.** Entities that adopt `IndexedEntity` and go into `CSSearchableIndex.indexAppEntities` are what Spotlight and Siri search, by meaning as well as words. iOS 27 adds `IndexedEntityQuery`, whose `reindexEntities` and `reindexAllEntities` the system calls when its copy is damaged ([Making app entities available in Spotlight](https://developer.apple.com/documentation/appintents/making-app-entities-available-in-spotlight), [IndexedEntityQuery](https://developer.apple.com/documentation/appintents/indexedentityquery)).
- **Snippets.** An intent can return a SwiftUI view (`ShowsSnippetView`), or a `SnippetIntent` (`ShowsSnippetIntent`, iOS 26) whose buttons run other intents. The system runs that one again after each button. Siri may only speak, so the dialog's `full` text has to stand alone ([Displaying static and interactive snippets](https://developer.apple.com/documentation/appintents/displaying-static-and-interactive-snippets)).
- **Where an intent runs.** `allowedExecutionTargets` (iOS 27: `.main`, `.appIntentsExtension`, `.widgetKitExtension`) names the processes that may run an intent or query. `supportedModes` (iOS 26) replaces `openAppWhenRun` ([IntentExecutionTargets](https://developer.apple.com/documentation/appintents/intentexecutiontargets), [Discover new capabilities in the App Intents framework](https://developer.apple.com/videos/play/wwdc2026/345/)).
- **On-screen awareness.** `.appEntityIdentifier` on views, `appEntityIdentifier` on an `NSUserActivity`, and `appEntityIdentifiers` on a notification's content (iOS 27) tell Siri what "this one" means ([Explore advanced App Intents features for Siri and Apple Intelligence](https://developer.apple.com/videos/play/wwdc2026/343/)).
- **Also new in 27.** `LongRunningIntent` runs past 30 seconds with its own Live Activity. `RelevantEntities`, `SyncableEntity`, `EntityCollection`, `IntentValueQuery` and `OwnershipProvidingEntity` are new too. `AppIntentsTesting` runs intents, queries and Spotlight searches from a test without Siri or UI automation.
- **The Siri AI Developer Preview.** It came with the 27.3 betas on 3 November 2026. Siri runs intents marked `@AppIntent(.tool)` from plain speech, using personal context and what's on screen, and shows entities as `CardSnippet`s. It needs Apple Intelligence, isn't in the EU on iPhone, and reaches only development builds and internal TestFlight. Adding any tool intent takes an app's App Shortcuts away from Siri. The 27.2 SDK has none of it ([Siri AI Developer Preview](https://developer.apple.com/documentation/appintents/siri-ai-developer-preview), [Bringing custom actions and content to Siri](https://developer.apple.com/documentation/appintents/bringing-custom-actions-and-content-to-siri)).

### What Visor does

- **Spotlight** finds open conversations by title, key and description, the pull requests they link, and open todos (`Visor/Siri/Entities.swift`). A result opens its conversation, the pull request on GitHub's screen, or Todos. `SpotlightIndex` tells the index only what changed in each dashboard from this phone's own Visor, starts over at each launch, and empties it on sign-out.
- **Siri phrases** work by voice with no setup, as App Shortcuts (`VisorShortcuts.swift`):

| Say                                     | Does                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| "What needs me in Visor?"               | Says how many things need you and the first three, with a snippet of four rows |
| "Start a Visor chat"                    | Asks what about, then starts the chat                                          |
| "How's TEST-428 doing in Visor?"        | Says its stage and what it's doing or waiting on, with a snippet of its stages |
| "Approve TEST-428 in Visor"             | Face ID, then "Start Branch for TEST-428?", then approves                      |
| "Talk to Visor", "Open Visor Needs you" | Unchanged                                                                      |

- **The server decides.** "What needs me" reads `GET /api/needs`, the list Home's Needs you shows, in its order. The snippet gives each row its own approve label, which runs `ApproveIntent` behind Face ID and redraws without the row, and Open. Approving by voice approves only what Needs you offers to approve, and says the conversation's state otherwise.
- **Names.** In a phrase, Siri matches the 30 most recent conversations by title or by key, said as "TEST 428". The app refreshes the phrases as they change. When Siri asks which one, or a picker searches, `SearchItems.matching` also takes just "428" or words from a title. Whether Siri hears keys well is for the phone to show.
- **They run in the app.** The new intents and entities sit in the app target, not `Shared`, with `allowedExecutionTargets` set to `.main`, since they need the session. They read Visor afresh, because Siri can start the app in the background before the stream has anything. The Live Activity and control intents in `Shared` keep `VisorIntents.handler`.
- **Wording.** What Siri says is built in `VisorKit/Models/Siri.swift` and tested in `SiriTests.swift`.
- **No free text in phrases.** An App Shortcut phrase takes only an entity or an enum, so "Start a Visor chat about …" can't be said in one breath. Siri asks what the chat is about.

Not done yet:

- **On-screen awareness.** `.appEntityIdentifier` on rows and the conversation, and entity ids on notifications. The server sends the notifications, so they'd need a notification service extension. Siri only reads them once Siri AI ships.
- **Tool intents** for the Siri AI preview, once its SDK is installed. Siri would then use them in place of the App Shortcuts.
- **`.system.searchInApp`** into the command palette.

`apps/ios/VisorUITests/SiriTour.swift` checks it in the simulator with `AppIntentsTesting`: Spotlight's index, names Siri resolves, each intent run, the snippet's Approve, and opening what was found. It runs only with `TEST_RUNNER_VISOR_SIRI_TOUR=1`. It starts a chat and approves a stage, so it also needs a demo of your own in `TEST_RUNNER_VISOR_SERVER` and `TEST_RUNNER_VISOR_WRITABLE_DEMO=1`. `AppIntentsTesting` needs iOS 27.2, so the tour weak links it and skips on older simulators, where the rest of the bundle still loads.

## Notifications and the Live Activity

### APNs

`apps/app/src/server/push/notices.ts` turns dashboard changes into notices, and `service.ts` sends each one to the web push browsers and to the APNs phones:

- **A token-based sender.** It signs an ES256 JWT with the `.p8` key from the paid developer account.
- **A second device list.** `PushConfig` gains a list of APNs tokens, with a register route.
- **The same notices.** Both lists get every notice. An APNs notice also carries a category for its actions, a `thread-id` per conversation and the conversation key, so a tap opens it.
- **Actions on the notification.** Approve calls `POST /approve` after Face ID, Stop calls `POST /stop`, and Reply is a text input that calls `POST /messages`.
- **Presence.** While it's open on a conversation, the app posts `POST /api/push/presence` as the web app does, so the server doesn't notify about what you're looking at.

APNs speaks only HTTP/2, which Bun's `fetch` doesn't (it fails with `Malformed_HTTP_Response`), so `apns.ts` sends through `node:http2`. The owner saves the `.p8` key's text, its Key ID, the Team ID and the bundle id with `POST /api/push/apns/key`. Visor keeps them in the push secret row beside the VAPID keys, and `GET /api/push` says only `apns: true`. The app posts its device token to `POST /api/push/apns/register` with `environment` `development` or `production`, and Visor drops a token Apple answers 410 or `BadDeviceToken` for.

### The Live Activity

A phone has one Live Activity for all its runs. Its content state, `RunsActivity` in VisorKit and `ActivityContent` in `activities.ts`, holds up to three runs, each with its title, key, stage among its stages, status and start time, plus how many run and how many wait on the owner in all, and what the lead run is doing or needs. Those two counts include runs with no row, so the island, the Lock Screen and StandBy show the real numbers, and the app works out how many rows were left out from them. The lead is the first run waiting on the owner, or else the first run.

Tickets and chats both show. A chat shows while a turn runs, whether the owner started it or a cron, Discord, voice or an agent did. When the turn ends and the owner has read the reply, the chat drops off at once. A reply he hasn't opened (`unseenCompletion` on the dashboard) keeps the row with status `reply`, reading "New reply", until the completion view clears it, and the next sync after that commit takes the row away. It counts toward what waits on the owner but never leads, so the island doesn't turn to it. A chat that asked the owner a question stays as waiting, the way a ticket's approval does. A chat has no stages, so its run carries `chat: true` and one stage named for its status line, like "Working". In the compact island its ring shows a chat bubble instead of a stage number. Its rows leave out the generated key, and it has no stage bar. An older app ignores the flag and shows the chat as a one-stage run. The heartbeat's and memory's background chats stay out. So do a split's runs, which show under the conversation that started them, and archived or snoozed conversations.

- **One run.** Compact, Sentinel looks toward a ring that fills stage by stage with the stage's number. Expanded, it shows the title, key and stage, a timer that ticks without pushes, the stage bar, what the run is doing, and Stop and Open.
- **Several.** Compact, one ring for all of them and the count. Expanded, each run has a row with its own ring and time. With more runs than rows, a quiet "and 2 more" follows the count in the header, since the island has no height for a fourth line, and the Lock Screen ends its list with it. Minimal, when another app shares the island, Sentinel sits inside the ring.
- **Needs you.** A run that waits on the owner stays and takes the island. Compact, it's a yellow dot and the word Approve, Reply or Blocked. Expanded, it's what its last stage found, with Approve, Reply and Open. Approve unlocks the phone first. An intent in a Live Activity can't take text, so Reply opens the conversation in the app with the composer open.
- **This phone's own Visor.** The Live Activity, the widgets and Siri follow it, and their Approve, Stop and links act there, even while a linked instance is on screen.
- **StandBy.** `isActivityFullscreen` swaps the Lock Screen layout for `StandByActivity`, which shows Sentinel big, what needs you, the time and each run with its ring, on black. The system dims it at night.

The island is black on every theme. On a light theme, `OnBlack` gives the island dark-theme text colors and lifts its hues toward white. The Lock Screen follows the theme. The widget extension reloads the theme each time it draws, since its process outlives a change in the app. The stage bar's current stage doesn't breathe: a Live Activity only animates between updates.

The app starts the activity when a ticket or a chat's turn runs and the phone has none, and ends any extra one a race with push-to-start leaves. The server starts one with the push-to-start token when a ticket or a chat's turn begins running on a phone without one, unless the owner is at the desktop app or has that conversation in view or on Discord, then waits for that activity's token before it sends another start. Updates arrive as APNs `liveactivity` pushes to the token from `POST /api/push/apns/activity`, one per phone. `activities.ts` and the app's `RunsActivity.of` pick and order the runs the same way, and `activities.fixtures.json` holds the cases both test.

It ends once nothing runs or waits on the owner, showing how each ticket ended for 15 minutes. Chats whose replies were read leave the ended activity, and one with only those is dismissed at once, by the server's push and by the app's own end alike. An older app shows a `reply` row as Done. The server sends an update only when the content changes, and a chat's content holds still through a turn, so a chat costs an update when its turn starts and one when it ends. A chat that runs alone ends the activity with its turn, so the next turn while the owner is away starts a new one, with the start's alert. A run waiting on the owner sends an update, not an alert, since the notification for that event already buzzes with its actions. What the agent is doing shows the run's status line; the tool it's running isn't on the dashboard the push service reads.

Ask Visor's island follows the Sentinel screen: the bars and phase colors, the eye looking at the bars while the owner talks, scanning side to side while Visor thinks, and glowing brighter while it speaks. Each glance while it thinks is a push, and with Reduce Motion the eye looks ahead instead.

## Order of work

| Step | Work                                                                                                                                                                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Backend: `needs` in the dashboard, the OpenAPI emit and its check, `POST /api/voice/ask`, the Pair an iPhone QR. The web app moves to the server's `needs`.                                  |
| 2    | `apps/ios` skeleton: sign-in, the pinned certificate, the dashboard stream, Home and the tab bar.                                                                                            |
| 3    | Chats and conversations: the stream and patcher, messages and tool batches, the composer with `/` and `@`, actions, `/btw`, the checklist and Agents panel, subagent sheets, ticket details. |
| 4    | Sentinel, the Talk to Visor control and the Siri phrase.                                                                                                                                     |
| 5    | APNs on the backend, notifications with actions, presence, then the Live Activity. This needs the paid developer account to be active.                                                       |
| 6    | Settings.                                                                                                                                                                                    |
| 7    | Next release: todos (`/api/todos`) and the calendar agenda (`/api/calendar/sources`), then widgets.                                                                                          |

Steps 2 to 4 need only the free Personal Team in Xcode. Its builds expire after 7 days on the phone.

## Testing

- Swift tests cover the patcher against the shared fixtures, the SSE client, the command list and the view models.
- UI tests run on the simulator against `bun run dev:demo` or a fixture Visor, never a real backend, paid models or workplace services.
- Xcode's Device Hub simulator checks iPhone Duo open, closed, folded and rotated.
- Backend changes follow the [testing guidance](testing.md), with bun tests beside each new route and `bun run test:affected`.

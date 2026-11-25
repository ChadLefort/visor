# iOS app

Visor's native iPhone app, in SwiftUI for iOS 27.0 and later, built with Xcode 27.2. It's a window onto the same backend as the desktop app and the phone PWA, and never runs agents itself. The [Visor iOS design canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf) is the visual reference. The terminal has [its own doc](ios-terminal.md).

## Working on it

Open `apps/ios/Visor.xcodeproj`. Put your team in a git-ignored `apps/ios/Local.xcconfig` (`VISOR_DEVELOPMENT_TEAM = …`) before running on a phone. Xcode keeps the folders in sync, so a new file in `Visor`, `VisorWidgets`, `VisorShare` or `Shared` joins its target without editing the project.

| Command                | Does                                                                     |
| ---------------------- | ------------------------------------------------------------------------ |
| `bun run swift:format` | Formats the Swift with Xcode's swift-format and `apps/ios/.swift-format` |
| `bun run test:swift`   | Tests the Swift packages and builds every app target on this Mac         |
| `bun run check`        | Checks Swift formatting and lint beside the TypeScript checks            |

The commit hook formats staged Swift, and `bun run test:affected` runs the Swift tests when `apps/ios` or what it shares changed. Without Xcode the Swift parts skip.

Debug launch arguments, for screenshots and states the simulator can't reach:

- `-VisorServer http://127.0.0.1:3142` signs in to `bun run dev:demo` on its own, and `-VisorOpen visor://chat/TEST-428` opens a screen.
- `-VisorOffline YES` fakes being offline. `-VisorHold 600` holds every request but the session, to show loading ghosts, and `-VisorHoldLaunch YES` holds the session too.
- `-VisorActivityDemo working|chat|many|crowd|needs` shows stand-in Live Activity runs, and `-VisorStandByDemo YES` draws their StandBy layout full screen.

UI tests (`apps/ios/VisorUITests`, one class per feature on `DemoTestCase`) run against the demo, never a real backend, paid models or workplace services. Environment variables go to xcodebuild with `TEST_RUNNER_` in front:

- `TEST_RUNNER_VISOR_SERVER` names another Visor, and `TEST_RUNNER_VISOR_WRITABLE_DEMO=1` says it's the tests' own, so the writing tests run.
- `TEST_RUNNER_VISOR_SHOTS=<folder>` saves every test's screenshots and runs `ScreenshotWalk`, a tool for the screens tests don't reach.
- `TEST_RUNNER_VISOR_SIRI_TOUR=1` runs `SiriTour`, which needs a writable demo and iOS 27.2's `AppIntentsTesting` (weak linked, so it skips on older simulators).
- `LinkedInstanceTests` need the demo started with `--linked`, which gives it a linked instance to switch to.
- The share tests drive Safari's and Photos' share sheets, so open a page with `xcrun simctl openurl` and add a photo with `xcrun simctl addmedia` first. `OnDevice` runs only on a phone, against its owner's Visor.

Keep Xcode's derived data outside the checkout while the demo runs, or its dev server reloads on every build.

## How the app is built

- **Not part of the Bun workspace.** It imports nothing from it and talks to the backend over HTTP only.
- **SwiftUI, Observation, Swift 6 strict concurrency.** No third-party packages unless one saves real work.
- **Targets:** the app, `VisorWidgets` (widgets, controls, the Live Activity) and `VisorShare` (the share extension). `Shared` builds into all three, and the share extension leaves out its intents, activities, `Bars` and `SentinelMark`. `VisorKit` is the local package for the client, wire types, streams and models.
- **Liquid Glass on controls only**: bars, tab bar, composer, menus, sheets. Content stays on the design system's flat surfaces, and the web app keeps its ban on frosted glass.
- **iOS 27.0, not 27.1.** The 27.1 simulator runtime runs only the iPhone Duo.

## Staying in step with the web

- **Wire types are hand-written.** `VisorKit` decodes only the fields it reads, every new field optional and unknown enum values kept. There's no OpenAPI document.
- **Captured fixtures keep them honest.** `bun run ios:fixtures <demo origin>` captures `VisorKit/Tests/VisorKitTests/Fixtures` from a demo started with `--port 0`. It can't capture `code-highlight.json` or `conversation.sse`. `check:generated` checks the committed captures against the server's schemas.
- **A rule both clients run keeps its `*.fixtures.json` beside it**, and both test suites read it. `packages/shared/shared-fixtures.json` lists them; Swift's `sharedFixture` reads only what's listed, and changing one runs the Swift tests.- **`tooling/ios-contract.ts` writes what the app shares with the web**: the tool catalog, Sentinel mark, themes, provider marks, JetBrains Mono and the server limits the app copies. `check:generated` keeps them current.
- **Slash commands are client-side.** The Swift composer mirrors `commands.ts`.
- **Settings the web owns stay on the web.** Home's cards are the web's `homeCards` and the slide-out follows the web's rail, so a view turned off there stays off on the phone. Only the tab picks (`tabPlaces`) and device settings like the Action button live on the phone.

## Talking to the backend

- **Sign-in is a browser's.** `POST /api/auth/sign-in/username` sets `visor.session_token`, kept in the Keychain. Sessions last 30 days and never refresh, so the app signs in again with the password, kept behind Face ID.
- **Every non-GET request carries `Origin`.** `request-policy.ts` and the LAN proxy refuse a POST without it.
- **Certificates.** The app accepts a certificate the phone trusts, or the authority from Add a phone's `visor://pair`. A linked instance's address uses the group's authority, so it needs that one.
- **Streams are SSE**: `/api/events` and `/api/tickets/:key/events`. Patch text offsets count UTF-16 code units. A revision gap means drop the state and reconnect for a fresh snapshot; there's no resume. Reconnects copy `apps/app/src/web/data/event-stream.ts`: back off to 30 seconds, call a stream dead after 15 silent seconds, reopen on foreground and network change.
- **Needs you comes from the server** (`GET /api/needs`), so the web, push and the phone read one list. Don't copy its rules into Swift.
- **Older Visors lack some routes.** Without the editor's phone host, `/api/rex` or `/api/code/highlight`, the app falls back: the web's own editor toolbar, no Terminals, plain diffs.

## Web pages inside the app

- **The editor and a conversation's changes are the web's own pages** in a web view, opened with `?phone=true` so they skip their own toolbar from the first paint. The app runs their commands through `apps/app/src/web/commands/phone-host.ts`. The pages report open files (`code/phone-tabs.ts`), comment threads (`code/phone-comments.ts`) and diff threads (`diff/phone-diff.ts`), and the app draws those as native menus and sheets. The page writes each message as the web would and the app posts it.
- **Browser** opens the `address` the server sends, asked for afresh at each open, since a mirrored site's address carries a one-time ticket that's good for a minute. `Site.listed` in VisorKit decides which links, typed addresses and chips are listed sites. WebKit's desktop mode on an iPhone only changes the user agent, so Desktop also holds the viewport at 1280.

## Share extension

- It runs without the app. The app leaves its server in the app group's defaults and a copy of the session cookie in the app group's Keychain (`VisorKit/Sharing/SharedSession.swift`) at each sign-in, and clears both at sign-out. The password stays the app's own.
- Memory is tight: pictures shrink to 2048 pixels as they're read (`ShrunkPicture.swift`), and files upload from a body written to disk a piece at a time (`VisorClient.upload`).
- A share extension can't open the app, so the sheet just says the chat started.

## Voice and Sentinel

- **One voice-processing audio engine** listens and speaks, so its echo canceller keeps Visor from hearing itself. Some phones get no mic sound with it on, so after a silent first second it listens without it, ignores what it hears while speaking and, hands-free, drops anything that repeats its reply or the owner's last words.
- **Sentinel's button is drawn over the iOS 27 `.prominent` tab** (`Sentinel/SentinelButton.swift`), since a system tab can't report a long press. The tab still holds the slot, and VoiceOver skips it.
- **The Action button fires only on press and hold**, so Ask Visor (`QuickAsk.swift`, answers without opening the app) and Talk to Visor (opens Sentinel) are separate controls.
- Requests go through the same `voice.ask` Home Assistant uses, so they land in the day's voice chat. The phone speaks with `/api/speech/speak`, or its own voice when the clip fails.

## Siri and Spotlight

- **No App Schemas.** None models a ticket moving through stages, and adopting a domain makes Xcode require its sibling schemas.
- **Intents run in the app** (`allowedExecutionTargets` `.main`), not `Shared`, since they need the session. They read Visor afresh, because Siri can start the app before the stream has anything. The Live Activity and control intents in `Shared` keep `VisorIntents.handler`.
- **The server decides.** "What needs me" reads `GET /api/needs`, and approving by voice approves only what Needs you offers.
- **No free text in phrases.** An App Shortcut phrase takes only an entity or enum, so Siri asks what a new chat is about.
- What Siri says is built in `VisorKit/Models/Siri.swift` and tested in `SiriTests.swift`. Spotlight's index (`Visor/Siri/Entities.swift`, `SpotlightIndex`) follows this phone's own Visor and empties on sign-out.
- **Not done:** on-screen awareness, tool intents for the Siri AI preview (adding any takes App Shortcuts away from Siri) and `.system.searchInApp`.

## Error reports

- **Sentry's Cocoa SDK is linked into the app target only**, not VisorKit or the share extension, whose memory is tight. It's the one package the app takes from outside, since a crash reporter has to run in the process that crashes.
- **Visor decides.** `GET /api/error-reports` answers `unavailable`, `blocked` (naming `DO_NOT_TRACK` or `DISABLE_ERROR_REPORTING`), `off` or `on` with the iPhone's address, and the app never reads its own environment or keeps an address. The switch in Settings, Error reports saves the `errorReports` setting through the same save as any switch, then asks again.
- **The app remembers the last `on`** in `AppPreferences.errorReportsTarget`, and `ErrorReporting.resume()` starts Sentry from it at launch, so a crash while launching is reported. The app asks again at sign-in and each time it comes forward, and any answer but `on` closes Sentry and forgets it, as does signing out. A Visor the phone can't reach leaves the last answer standing, so a phone that's offline keeps reporting as the owner last chose until it hears otherwise. Without an answer the app never starts Sentry.
- **Crashes and errors only.** `ErrorReporting.start` turns off sessions, performance tracing, app hangs, network tracking, failed-request capture, MetricKit, swizzling, breadcrumbs, screenshots and view hierarchies, and sends no personal data. Sentry Cocoa gives each install a user id of its own, so `beforeSend` clears the user and the server name, and runs each message and exception through `ErrorReportScrub`. That is the web's and the backend's message rule, carried in `contract.json` from `MESSAGE_RULES`, and `error-report-scrub.fixtures.json` holds the cases both suites read.
- **Server failures are the one error it reports itself.** `VisorClient` calls `serverFailed` for an answer of 500 or more, with the status and the first part of its path, like `tickets`, and nothing that came back.

## Notifications and the Live Activity

- **APNs goes through `node:http2`** (`apps/app/src/server/push/apns.ts`), since Bun's `fetch` doesn't speak HTTP/2 and fails with `Malformed_HTTP_Response`. The owner enters the `.p8` key, Key ID and Team ID in Settings, Notifications; `GET /api/push` only says `apns: true`. Tokens Apple answers 410 or `BadDeviceToken` for are dropped.
- **One Live Activity per phone**, up to three runs, with counts that include runs without a row. `activities.ts` and `RunsActivity.of` pick and order runs the same way.
- **It follows this phone's own Visor**, as the widgets and Siri do, even while a linked instance is on screen.
- **Chats.** A chat shows while a turn runs, and drops off once its reply is read. An unread reply stays as `reply` but never leads. Heartbeat, memory, split, archived and snoozed chats stay out.
- **Updates cost pushes.** The server sends one only when the content changes, so a chat costs one at turn start and one at the end. A run waiting on the owner sends an update, not an alert, since its notification already buzzes.
- **The server starts one** with the push-to-start token when nothing is showing, unless the owner is at the desktop, viewing that conversation or on Discord. The app ends any extra one a race leaves.
- **The island is black on every theme**, so `OnBlack` gives it dark-theme text on light themes. The widget extension reloads the theme each draw, since its process outlives a change. A Live Activity only animates between updates, so nothing breathes.

## Only a phone can prove

Siri by voice, the share extension's memory limit with a large file, the Keychain group on a signed build, the echo canceller and talking over Visor, the Action button's background intent and island update rate and signing in to a real linked instance.

Backend changes for the app follow the [testing guidance](testing.md), with bun tests beside each new route.

The iPhone app's Swift checks:

- `bun run lint` runs swift-format and SwiftLint 0.65.1. `tooling/swiftlint.ts` downloads SwiftLint's portable build from its GitHub release into `.cache/swiftlint` and checks its SHA-256, so nothing is installed. A lint that can't fetch it fails and names `bun run swift:lint:fetch`.
- `apps/ios/.swiftlint.yml` uses the TypeScript side's limits: function bodies of 80 lines and a cyclomatic complexity of 35, plus types of 400 lines and files of 600. It also forbids force unwraps, casts and tries, `print` and its kin, and leftover TODOs. A disable command covers one line with `disable:next` or `disable:this`, and names its rules, then a dash and a reason of at least 10 characters: `// swiftlint:disable:next force_cast - the reason`. A custom rule fails any other form, and SwiftLint's own rules fail one that names no real rule or covers nothing.
- `bun run test:swift` builds VisorKit and the terminal package from scratch and runs their tests. Then it builds the Visor and VisorSnapshots schemes for a simulator, which covers every app target. It takes about five minutes, and fails without the `ghostty-vt.xcframework` that `bun run ios:ghostty` builds.
- SwiftLint's analyzer then checks each module the build compiled app Swift into for unused declarations, reading the compiler call Xcode logged for it. It fails if SwiftLint reads fewer files than the module has, or if an app Swift file is in no target. Shared's files build into the app and both extensions, so a declaration there counts as unused only when all three report it. `.swiftlint.yml` skips open intents, which only the system calls. `unused_import` stays off, since it reported imports files need, like Foundation for `exp`.
- Compiler warnings are errors in every target, and a warning in the build logs fails `test:swift` and the snapshot run, since some concurrency warnings get past warnings-as-errors. The UI tests keep `nonisolated` default isolation, because a MainActor default gives their classes initializers that clash with XCTest's. Their base classes and `XCTestCase` helpers are `@MainActor` instead, and they override the `async` `setUp`, which Swift lets them run on the main actor.
- Snapshot tests compare key views with reference images on one pinned simulator: see [iPhone snapshots](testing.md#iphone-snapshots).

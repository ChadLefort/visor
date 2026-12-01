# iOS app

Native iPhone app in SwiftUI for iOS 27.0+ (Xcode 27.2). It connects to the same backend as the desktop app and PWA and runs no agents locally. Visual reference is the [Visor iOS design canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf); see [iPhone terminal](ios-terminal.md) for terminal internals.

## Working on it

Open `apps/ios/Visor.xcodeproj`. Set `VISOR_DEVELOPMENT_TEAM = ...` in git-ignored `apps/ios/Local.xcconfig` before deploying to hardware. Xcode syncs folders automatically, so files added to `Visor`, `VisorWidgets`, `VisorShare`, `VisorNotifications`, or `Shared` join their targets without project edits. Keep Xcode DerivedData outside the checkout while the demo runs or the dev server will reload on every build. The bench builds Visor Bench with `apps/ios/Bench.xcconfig`, its own bundle id, app group, Keychain and URL scheme, so it installs beside your Visor ([the bench](bench.md#iphone)).

| Command                | Does                                                                    |
| ---------------------- | ----------------------------------------------------------------------- |
| `bun run swift:format` | Formats Swift using Xcode's `swift-format` and `apps/ios/.swift-format` |
| `bun run test:swift`   | Tests Swift packages and builds all app targets on this Mac             |
| `bun run check`        | Runs Swift formatting and lint alongside TypeScript checks              |

The pre-commit hook formats staged Swift, and `bun run test:affected` runs Swift tests when `apps/ios` or shared contracts change. Swift steps skip when Xcode is absent.

Debug launch arguments for simulator states and screenshots:

- `-VisorServer http://127.0.0.1:3142` auto-signs in to `bun run dev:demo`; `-VisorOpen visor://chat/TEST-428` deep-links to a screen.
- Only `-VisorServer` (`Server.parseDemo`) also takes `http://` to this network (`10/8`, `172.16/12`, `192.168/16`, link-local `169.254/16` or `.local`), so a phone reaches the bench's demo on the Mac. `-VisorHeader "Name: value"` sends that header with each demo request, as the bench's gate asks. Release builds have neither.
- `-VisorOffline YES` simulates offline mode; `-VisorHold 600` delays non-session requests to show skeletons; `-VisorHoldLaunch YES` holds the session too.
- `-VisorActivityDemo working|chat|many|crowd|needs` shows sample Live Activities; `-VisorStandByDemo YES` renders StandBy full screen.
- `-VisorNotifyDemo TEST-428` sends that chat's reply notice once the app is in the background, so tapping it opens the chat as a real notification does.

UI tests (`apps/ios/VisorUITests`, subclassing `DemoTestCase`) run against the demo only, never a real backend, paid models, or workplace services. Pass `xcodebuild` env vars with a `TEST_RUNNER_` prefix:

- `TEST_RUNNER_VISOR_SERVER` targets another Visor; `TEST_RUNNER_VISOR_WRITABLE_DEMO=1` enables mutating tests.
- `TEST_RUNNER_VISOR_SHOTS=<folder>` saves test screenshots and runs `ScreenshotWalk`.
- `TEST_RUNNER_VISOR_SIRI_TOUR=1` runs `SiriTour` (requires writable demo and iOS 27.2 `AppIntentsTesting`, weak-linked so older simulators skip it).
- `LinkedInstanceTests` requires the demo started with `--linked`.
- `PerformanceTests` runs only from `bun run bench --only ios`, which names the long chat it opens in `TEST_RUNNER_VISOR_BENCH_CHAT` (see [the bench](bench.md#iphone)). `TEST_RUNNER_VISOR_DEMO_HEADER` becomes `-VisorHeader`.
- Share sheet tests require opening a Safari page (`xcrun simctl openurl`) and adding a photo (`xcrun simctl addmedia`) first. `OnDevice` runs only on physical hardware against the owner's Visor.

## How the app is built

- **Outside the Bun workspace.** Imports nothing from Bun and talks to the backend over HTTP only.
- **Stack.** SwiftUI, Observation, Swift 6 strict concurrency. Avoid third-party packages unless they solve a major need.
- **Targets.** Main app, `VisorWidgets` (interactive widgets, controls, Live Activities), `VisorShare` (share extension), and `VisorNotifications` (notification service extension, which opens sealed alerts). `Shared` compiles into the first three, excluding intents, activities, `Bars`, `MascotMark`, `StatusLook.swift`, and `WidgetViews.swift` from `VisorShare`. `VisorKit` holds the HTTP client, wire types, SSE streams, `WidgetSnapshot`, and models.
- **Packages.** The main app target links local packages `VisorKit`, `GhosttyVT` (`ghostty-vt.xcframework`), and `WhisperCore` (`whisper.xcframework`), plus Sentry Cocoa as the external error-reporting package (`VisorSnapshotTests` also links `swift-snapshot-testing`). `WhisperCore` and Sentry are app-target only (never `VisorKit`, `VisorWidgets`, `VisorShare`, or `VisorNotifications`).
- **Liquid Glass on controls only.** Use on bars, tab bar, composer, menus, and sheets. Keep content on flat design-system backgrounds; the web app still bans frosted glass.
- **Target iOS 27.0, not 27.1.** The 27.1 simulator runtime supports only iPhone Duo.

## Staying in step with the web

- **Hand-written wire types.** `VisorKit` decodes only fields it uses, makes new fields optional, and preserves unknown enum values. There is no OpenAPI spec.
- **Fixture parity.** `bun run ios:fixtures <demo origin>` captures `VisorKit/Tests/VisorKitTests/Fixtures` from a `--port 0` demo (excluding `code-highlight.json`, `conversation.sse`, and `needs.sse`). `check:generated` validates committed captures against server schemas.
- **Shared rules.** Logic duplicated in TypeScript and Swift keeps a `*.fixtures.json` file listed in `packages/shared/shared-fixtures.json`. Swift's `sharedFixture` loads only listed files, and edits trigger Swift tests.
- **Generated contract.** `tooling/ios-contract.ts` exports the tool catalog, the mascot mark, themes, provider marks, JetBrains Mono, and server limits into the app; `check:generated` verifies freshness.
- **Client-side slash commands.** The Swift composer mirrors `commands.ts`.
- **Web-owned settings.** Home cards follow web `homeCards` and the drawer follows the web rail. Only `tabPlaces` and device settings (such as Action button) live on the phone.

## Talking to the backend

- **Session auth.** `SignInView` probes `GET /api/auth/methods` (falling back to password-only on older servers). Password sign-in (`POST /api/auth/sign-in`) handles 2FA challenges inline (`/api/auth/two-factor/verify-totp` or `/verify-backup-code`) and stores `visor.session_token` plus any `trust_device` cookie in Keychain so Face ID 30-day session renewal stays seamless. When OIDC is enabled, `SignInView` reads the configured provider's button metadata (`displayName`, `color`, `ink`, `preset`) from `GET /api/auth/methods`, launches `ASWebAuthenticationSession` with a fresh PKCE S256 challenge (`GET /api/auth/oidc/mobile/start?code_challenge=<challenge>&code_challenge_method=S256`, which first moves the browser to the origin the identity provider sends it back to), waits for the universal link `https://visor.chadlefort.com/app/sso` (`MOBILE_SSO_CALLBACK`, which iOS hands only to the app the domain's `apple-app-site-association` names under `webcredentials`, so no other app can take the claim), and redeems `{ claim, codeVerifier }` via `POST /api/auth/mobile/redeem` (never putting session cookies in URLs).
- **Origin header.** Every non-GET request sends `Origin`; `request-policy.ts` and the LAN proxy reject POSTs without it.
- **Certificates.** Trusts phone-trusted certs, plus the Visor CA from `visor://pair` or a nearby advert, but only for Visor's own hosts: each `VisorClient` anchors it for its own origin (linked instances get their own client with the group CA), the editor for the Visor origin, and Browser for that origin, the linked members and the hosts `/api/sites` mirrors (`ServerTrust.anchor`). Every other host gets system trust only.
- **Pairing.** A `visor://pair` link only offers its Visor: `AppModel.trustOffer` asks the owner first, naming the origin and the CA's SHA-256 fingerprint in Apple's pairs, and warns when it would replace the certificate trusted for this phone's own origin (`PairingLink.offer`). Nothing is fetched before that, the CA comes only from `caUrl` on the origin's own host (otherwise the phone signs in with system trust and adopts the CA after sign-in), and a signed-in phone shows sign-in over the app (`changingServer`), keeping the old session until the new sign-in works. Links in the app's own text (`openLink`) never pair; the scanner and links opened from outside do, after the question. Nearby adverts show the same question, and adverts that claim one id with different addresses or CAs list as conflicts (`NearbyVisor.grouped`).
- **Cleartext.** `Server.parse` takes `http://` only for loopback (the demo), and a saved `http://` sign-in to anywhere else signs in again. Debug demo mode alone widens it to this network (see the launch arguments above).
- **Requests.** `VisorClient.request` refuses an absolute address off its origin and any `.` or `..` path segment, escaped or not, so the cookie never leaves its Visor.
- **Sign-out.** `AppModel.signOut` posts `/api/auth/sign-out` (`AUTH_ENDPOINTS.signOut`) best effort, then clears local state, drafts included. Signing in to another Visor through pairing does the same for the one before, once the new sign-in works.
- **SSE streams.** Uses `/api/events` and `/api/tickets/:key/events` with UTF-16 patch offsets; revision gaps drop state and reconnect (no resume). Reconnects match `apps/app/src/web/data/event-stream.ts` (30 s max backoff, 15 s silence timeout, reopen on foreground or network change).
- **Server-owned Needs you.** Reads `GET /api/needs` directly; do not duplicate its rules in Swift.
- **Backward compatibility.** When an older Visor lacks the editor phone host or `/api/code/highlight`, the app falls back to the web editor toolbar and plain diffs. When `/api/rex` is missing, `TerminalsView` keeps the Visor `Home` shell and shows an error note inside the `Rex` section.

## Web pages inside the app

- **Editor and diffs.** The editor's web view keeps to the Visor origin (other links open outside the app), takes the session cookie as HttpOnly, and reads `visorEditor` messages only from frames on that origin. Loads web pages in a web view with `?phone=true` to hide web toolbars from first paint, dispatching commands via `apps/app/src/web/commands/phone-host.ts`. Pages report open files (`code/phone-tabs.ts`), comment threads (`code/phone-comments.ts`), and diff threads (`diff/phone-diff.ts`) for native menus and sheets; the page builds each message and the app posts it.
- **Artifacts.** `create_artifact` results show as cards in the transcript, and the Details panel lists them; the viewer picks versions and deletes. Markdown renders natively with the transcript's local image policy; other kinds load by address in a web view with its own non-persistent store, so the server's `sandbox` policy applies. The session cookie leaves that store before the page runs, and links or new windows open outside the app.
- **Browser.** Fetches a fresh `address` on every open because mirrored site tickets expire in 1 minute. `Site.listed` in `VisorKit` classifies listed sites. Desktop mode forces a 1440 px viewport because iOS WebKit desktop mode only changes the user agent.

## Share extension

- **Widgets.** The app alone writes the widget snapshot (`AppGroup.save`, with when it saved). Widgets and the Needs you control show it while it's under 15 minutes old, and otherwise read `/api/needs` and `/api/dashboard` themselves for what they show, without writing back. Lock Screen families are `privacySensitive`.
- Runs independently of the app. Sign-in writes the server URL to app group defaults and copies the session cookie to app group Keychain (`VisorKit/Sharing/SharedSession.swift`); sign-out clears both. The owner password never enters the app group.
- Under tight extension memory limits, `ShrunkPicture.swift` downscales images to 2048 px while reading, and `VisorClient.upload` streams request bodies from disk.
- Share extensions cannot launch the main app, so the sheet simply confirms the chat started.

## Voice and the mascot

- **Single audio engine.** One engine (`VoiceEngine`, wrapped by `VoiceSession`) handles both voice-chat mic+playback (hands-free turns cancel echo, falling back without it after 1 s of silence and dropping echoes of its reply or the owner's last utterance; held turns hush Visor and skip echo cancellation, and on release finalize the transcriber through the last tapped audio instead of tearing it down) and non-playback dictation (`AudioSession.Use.dictation`) for Apple's on-device `SpeechAnalyzer` and 16 kHz mono Float32 PCM capture for local Whisper. Hands-off turns use `SpeechActivity` adaptive noise-floor VAD in `VisorKit`.
- **Local Whisper.** Runs via the local `WhisperCore` package (`apps/ios/WhisperCore`, wrapping `whisper.xcframework` / `whisper.cpp`, and passing `"en"`, since every offered model is English only). `WhisperStore` downloads models from `ggerganov/whisper.cpp` at pinned commit `5359861c739e955e79d9a303bcbc70fb988958b1` and stream-verifies SHA-256 with `CryptoKit`.
- **The mascot button.** Drawn over the iOS 27 `.prominent` tab (`Mascot/MascotButton.swift`) because system tabs don't report long presses; the underlying tab reserves space and is hidden from VoiceOver. The mascot opens as an overlay in `RootView`, not a full-screen cover, which would take the tabs out of the window and cancel the held button's touch.
- **Action button.** Fires only on press-and-hold and can't report the release, so both voice controls end a turn at a pause. Talk to Visor opens the mascot's screen. Ask Visor (`Mascot/QuickAsk.swift`) answers without opening the app, as an `AudioRecordingIntent` that starts its Live Activity before recording, runs only in the app (`allowedExecutionTargets = .main`, since the widget extension has no handler) and keeps the mic going in the background through the `audio` background mode. The mascot's screen rests when the app leaves the foreground.
- **Backend path.** Uses Home Assistant's `voice.ask` route so turns land in the daily voice chat, speaking via `/api/speech/speak` with local TTS fallback.

## Siri and Spotlight

- **No App Schemas.** None fit staged tickets, and adopting one forces its sibling schemas in Xcode.
- **Execution.** Intents run in the app (`.main`) to access the session and fetch fresh state since Siri may launch before SSE connects. Live Activity and control intents in `Shared` keep `VisorIntents.handler`.
- **Locked phone.** Intents that read what agents do or start or approve work (`NeedsYouIntent`, `ConversationStatusIntent`, `StartChatIntent`, `ApproveConversationIntent`) require authentication, so a locked phone unlocks first.
- **Server authority.** "What needs me" calls `GET /api/needs`, and voice approvals act only on items Needs you offers.
- **Phrases.** App Shortcut phrases accept only entities or enums (no free text), so Siri prompts for new chat topics.
- **Shortcuts chaining.** Intents expose `parameterSummary` and `ReturnsValue` results (`NeedEntity`, `ConversationEntity`, status strings), and entities expose read-only `@Property` metadata so downstream Shortcuts actions can inspect or chain them.
- **Spoken output and index.** `VisorKit/Models/Siri.swift` formats responses (tested in `SiriTests.swift`). `SpotlightIndex` (`Visor/Siri/SpotlightIndex.swift`) tracks the phone's own Visor and clears on sign-out.
- **Deferred.** On-screen awareness, Siri AI preview tool intents (which disable App Shortcuts), and `.system.searchInApp`.

## Error reports

- **App target only.** Links Sentry Cocoa (the only external error-reporting package; local packages `GhosttyVT` and `WhisperCore` are also app-target only, and `VisorSnapshotTests` links `swift-snapshot-testing`) into the main app, never `VisorKit`, `VisorWidgets`, or `VisorShare`.
- **Server-controlled.** `GET /api/error-reports` returns `unavailable`, `blocked` (naming `DO_NOT_TRACK` or `DISABLE_ERROR_REPORTING`), `off`, or `on` with the iOS DSN. The app stores no DSN or env checks; toggling Settings > Error reports saves `errorReports` and re-queries.
- **No launch persistence.** Sentry starts only after `ErrorReporting.ask` hears `on` (on sign-in and foreground), so a crash before that answer goes unreported. Any other answer, an unreachable server or sign-out closes Sentry.
- **Scrubbing.** `ErrorReporting.start` disables sessions, performance tracing, app hangs, network/failed-request capture, MetricKit, swizzling, breadcrumbs, screenshots, and view hierarchies. `beforeSend` strips user ID, server name, extra, breadcrumbs, request, transaction and modules, keeps only the contexts `scrubReport` keeps (`ErrorReportScrub.contexts`, from `contract.json` `KEPT_CONTEXTS`, so Cocoa's device, app and culture contexts stay home), and scrubs messages/exceptions with `ErrorReportScrub` (from `contract.json` `MESSAGE_RULES`, verified by `error-report-scrub.fixtures.json`). Settings, Error reports shows `ErrorReportFacts` from the same contract as the web.
- **Manual capture.** Each signed-in `VisorClient` is given `ErrorReporting.serverFailed`, which it calls on HTTP >=500 with only the status code and first path segment (e.g. `tickets`), never response bodies. Sign-in probes, widgets and the share extension pass none.

## App Store

- **Privacy.** `Shared/PrivacyInfo.xcprivacy` declares crash and other diagnostic data (opt-in error reports: not linked, no tracking, app functionality), UserDefaults, and file timestamps (`C617.1`, for the `stat` family libghostty-vt and Sentry call). Settings, About links the privacy policy at `https://visor.chadlefort.com/privacy/`.
- **Notices.** `bun run notices` writes `Visor/Licenses/THIRD-PARTY-NOTICES.md` from `tooling/notices` (libghostty-vt, whisper.cpp, Sentry Cocoa and the fonts, at their pinned versions); Settings, About, Open-source notices shows it.

## Notifications and the Live Activity

- **APNs via stateless Cloudflare Worker relay.** `apps/app/src/server/push/apns.ts` forwards opted-in alerts and Live Activities to `apps/push-relay` (`visor.chadlefort.com/push`), which signs them with the publisher's APNs `.p8` key stored in Cloudflare Worker Secrets and delivers them to Apple with invocation logging disabled. Owners opt in under Settings > Notifications (`POST /api/push/apns/enabled`). Tokens returning 410 or `BadDeviceToken` are removed. A push names the environment the phone registered with, which its credential is for; the relay retries once in the other APNs environment on `BadDeviceToken`, for Release builds signed with a Development profile.
- **App Attest.** The relay pushes only to a token the real app proved itself for. On registering, the phone asks its Visor which relay it sends through (`relayUrl` from `GET /api/push`, null when iPhone notifications are off there, which Settings > Notifications then says). `RelayAttest` generates a `DCAppAttestService` key (its id kept in the Keychain until it is attested), gets a challenge from that relay's `APNS_RELAY_CHALLENGE_PATH`, attests the key over `SHA256(challenge + token + environment)` (the UTF-8 of the strings as sent, `PushRelay.clientDataHash`) and posts `{ keyId, attestation, challenge, token, environment }` to `APNS_RELAY_REGISTER_PATH`. The relay's `credential` is kept in the Keychain for that relay, token and environment, so the phone attests again only when one changes or the relay stops taking it, and goes to the phone's Visor as `relayCredential` with `POST /api/push/apns/register`. When the relay answers 401 for a phone's credential, as after `RELAY_SECRET` changes, the server marks it refused, and the phone's next register with that credential (it registers on every launch) answers `attest: true`; the app drops its kept credential, attests again and registers with the new one, which clears the mark. `apps/push-relay/src/app-attest.ts` checks the chain to Apple's App Attestation Root CA (embedded, never fetched), the nonce, `APP_ID`'s rpIdHash, counter 0, either App Attest AAGUID (rpIdHash already pins the team and bundle, and a Release build signed with a Development profile attests in production while its APNs token is a development one) and the key id before it answers `{ credential }`, an HMAC of the token and environment; a real device's attestation from `veehaitch/devicecheck-appattest` checks the embedded root in `app-attest.test.ts`. The relay refuses any push whose credential doesn't match its token, before any APNs call. The entitlement's `com.apple.developer.devicecheck.appattest-environment` follows `VISOR_APP_ATTEST_ENVIRONMENT` (`development` in Debug, `production` in Release). Where App Attest is missing (simulators, some older iPhones) the phone doesn't register, and Settings > Notifications says why.
- **The relay is open to the internet.** Beyond the credential, it limits abuse with Cloudflare rate limiting bindings per caller address and per token (`ratelimits` in `wrangler.jsonc`, and the relay answers 503 without both, `RELAY_SECRET` or `APP_ID`) and a JSON body with a declared size of at most 8 KB (16 KB to register).
- **Sealed alerts.** `POST /api/push/apns/register` answers a `pushKey` (32 random bytes, base64url) that stays the same while the token stays registered, stored with the token in the `push` secrets row and on the phone in the Keychain under the app group (`SharedPushKey`, after first unlock, this device only), where `VisorNotifications` can read it. The server seals each alert's title, body, `exp` (24 hours), category, thread and what it opens or answers as `enc`: AES-256-GCM under HKDF-SHA256 of the key (`PUSH_ENVELOPE` in `packages/shared/src/push.ts`). APNs and the lock screen see only `ALERT_PLACEHOLDER`, which the relay sends for every alert. `NotificationService` opens `enc` with VisorKit's `PushEnvelope` and shows the real text, category and thread, with the opened fields and `APNS_VERIFIED_KEY` in `userInfo`; an alert it can't open or that has expired shows `ALERT_UNREADABLE_BODY` with nothing to act on. `Notifications.handle` acts only on `PushAlert(verified:)`, which needs that marker and an unexpired `exp`; anything else opens Home. Both sides read `packages/shared/src/push-envelope.fixtures.json`. A long body loses its end so `enc` stays within `APNS_ENVELOPE_MAX`.
- **Plaintext Live Activities.** A Live Activity can't pass through a service extension, so it goes to Apple as it is. The relay takes only `LiveActivityContentSchema` content within `LIVE_ACTIVITY_LIMITS`, and the app acts on nothing in it. It names the phone's device token as `device` and carries that phone's credential, so the phone never attests its activity tokens.
- **Bound actions.** An approval alert carries `stage`, which `POST /api/tickets/:key/approve` refuses when another stage waits. A Rex alert carries `promptId`, sent back with the answer, and a stale or failed answer shows as a failure in the app. Every action button requires device authentication.
- **Masked text.** `maskSecrets` runs on every notice's title and body in `notify` and `relay` (`service.ts`), covering APNs, Web Push and forwarding to the leader, and on Live Activity text in `activities.ts`.
- **Leaving.** Signing out, or signing in to another Visor, deletes the app group's push key, and signing out calls `POST /api/push/apns/unregister` and unregisters from remote notifications. Settings > Notifications on the web lists browsers and phones by an opaque id and removes them through `POST /api/push/devices/remove`.
- **Single Live Activity.** Shows up to 3 runs plus overflow counts (`activities.ts` and `RunsActivity.of` share selection/ordering) and tracks only the phone's own Visor even while viewing a linked instance.
- **Chat visibility.** Shows active turns and unread replies (`reply` never leads), dropping once read. Excludes heartbeat, memory, split, archived, and snoozed chats.
- **Push budget.** Sends updates only on content changes (start and end of a turn). Waiting runs send silent updates because their notification already alerts. Push-to-start launches an activity when none is active unless the owner is at the desktop, viewing the conversation, or on Discord; the app closes duplicates from races.
- **Visuals.** Dynamic Island is always black, so `SurfaceColors.onBlack` (`Shared/StatusLook.swift`) forces One Dark's light text and muted colors and lifts accent and status hues toward white on light themes so it stays legible. Interactive widgets (`NeedsYouWidget` with Face ID Approve and quick replies/Answer, `WorkingWidget` with stage ring/bar and Stop, `AskVisorWidget` with Talk to Visor and New chat) and Control Center controls (`NeedsYouControl` live count, `NewChatControl`, `TalkToVisorControl`, `AskVisorControl`) reload the theme on each draw; Live Activities cannot run continuous animations.

## Only a phone can prove

Physical hardware is still required to test voice Siri, Face ID prompts from Home Screen widget actions, Control Center live-count refresh, share extension memory on large files, signed Keychain groups, echo cancellation and barge-in, held-turn capture, the Action button opening the mascot from a cold launch and from the background, Ask Visor answering in the Dynamic Island, Dynamic Island rate limits, and real linked-instance sign-in.

Backend route changes follow [testing](testing.md) with colocated Bun tests. Swift checks:

- **Lint.** `bun run lint` runs `swift-format` and SwiftLint 0.65.1. `tooling/swiftlint.ts` downloads and SHA-256 verifies SwiftLint into `.cache/swiftlint` (failing with `bun run swift:lint:fetch` if offline).
- **Rules.** `apps/ios/.swiftlint.yml` mirrors TS limits (80 lines/function, complexity 35, 400 lines/type, 600 lines/file) and bans force unwraps/casts/tries, `print`, and TODOs. Line disables require `disable:next` or `disable:this`, rule names, and a 10+ char reason (for example `// swiftlint:disable:next force_cast - the reason`).
- **Build and unit tests.** `bun run test:swift` (~5 min) builds and tests `VisorKit` and the terminal package from scratch, then builds `Visor` and `VisorSnapshots` for simulator (requires `ghostty-vt.xcframework` from `bun run ios:ghostty`).
- **Unused code analyzer.** SwiftLint checks compiled app modules from Xcode build logs, failing if files are missed or unassigned to a target. `Shared` declarations count as unused only if all three targets report them; open intents are excluded and `unused_import` stays off (false positives like Foundation for `exp`).
- **Warnings and isolation.** Warnings are errors, and build logs are scanned for leaked concurrency warnings. UI tests keep `nonisolated` default isolation to avoid XCTest initializer clashes, marking base classes and helpers `@MainActor` and overriding `async setUp`.
- **Snapshots.** See [iPhone snapshots](testing.md#iphone-snapshots).

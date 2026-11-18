# iOS app plan

A plan, written 2026-11-18. Nothing here is built yet.

Visor gets a native iPhone app in SwiftUI, for iOS 27.1 and later only, built with Xcode 27.1. It's a window onto the same backend as the desktop app and the phone PWA, and it never runs agents itself. The screens are on the [Visor iOS design canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf), which is the visual reference for everything below.

## What the first release does

| Area                   | In the first release                                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Home                   | Sentinel greeting, the Needs you count and card, Start and Approve from a row, the composer to start a chat                                                                                                                                                                                            |
| Chats                  | The list (Needs you, recent, snoozed, archived), swipe to snooze or archive, search                                                                                                                                                                                                                    |
| Conversation           | Live messages and tool batches, the tool call sheet, the composer with images and files, `/` commands, `@` mentions, suggested replies, Approve, Stop, Auto or Manual, the checklist and Agents panel, subagent sheets, `/btw` side chats, ticket details, the Runs panel read-only with Open and Stop |
| Sentinel               | Full screen voice in the frame's phases (listening, thinking, speaking) on the day's voice chat                                                                                                                                                                                                        |
| Action button and Siri | A Talk to Visor control for the Action button, Control Center and the Lock Screen, and a Siri phrase                                                                                                                                                                                                   |
| Notifications          | Approvals, blockers, questions and finished chats, with Approve, Reply and Stop on the notification                                                                                                                                                                                                    |
| Live Activity          | The running item's stage on the Lock Screen and in the Dynamic Island, ending when it hands back or needs you                                                                                                                                                                                          |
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
3. The reply comes back as `{ speech, listen }`.
4. The app speaks it with `POST /api/speech/speak`, then streams the clip from `/api/speech/clips/:id/audio`.
5. When `listen` is true, Sentinel keeps the mic open for the answer.

`voice.ask` is built inside the Home Assistant runtime today. Check that it exists when Home Assistant isn't set up, and move it out of the runtime if it doesn't.

### The control

A `ControlWidget` button runs a `TalkToVisorIntent` that opens the app straight to Sentinel. The owner picks it in iOS Settings, Action Button, Controls, and the same control shows in Control Center and on the Lock Screen. An `AppShortcutsProvider` adds "Talk to Visor" to Siri.

Still to check: whether an `AudioRecordingIntent` can start listening without bringing the app forward. Opening the app works either way.

## Notifications and the Live Activity

### APNs

Push today is web push only:

- `apps/app/src/server/push/notices.ts` turns dashboard changes into notices.
- `service.ts` sends them with `sendToDevices`.

APNs goes beside web push:

- **A token-based sender.** It signs an ES256 JWT with the `.p8` key from the paid developer account.
- **A second device list.** `PushConfig` gains a list of APNs tokens, with a register route.
- **The same notices.** Both lists get every notice. An APNs notice also carries a category for its actions, a `thread-id` per conversation and the conversation key, so a tap opens it.
- **Actions on the notification.** Approve calls `POST /approve` after Face ID, Stop calls `POST /stop`, and Reply is a text input that calls `POST /messages`.
- **Presence.** While it's open on a conversation, the app posts `POST /api/push/presence` as the web app does, so the server doesn't notify about what you're looking at.

Still to check: APNs needs HTTP/2. See whether Bun's `fetch` uses it to `api.push.apple.com`, or use `node:http2`.

### The Live Activity

It shows the running item's title, its stage among the workflow's stages, what the agent is doing and how long it's been running. In the Dynamic Island it shrinks to the Sentinel mark and the stage, and the expanded view adds Stop.

The app starts it for the most recent working item when you send a message or approve a stage. The server can also start one with an APNs push-to-start token, so a run that begins while the app is closed still gets one. Updates arrive as APNs `liveactivity` pushes. The server keeps each activity's update token and sends new content state when the stage or status changes.

It ends when the item hands back, needs approval or asks a question. The end alerts, so it replaces the separate notification for that event.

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

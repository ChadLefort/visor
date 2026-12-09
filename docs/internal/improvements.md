# Improvements and feature cleanup

Open items only. Remove finished work; Git history tracks it.

## Performance

### iPhone scroll CPU

On the owner's iPhone, six fast flicks back through the demo's 300-turn chat take 6.1 s of CPU (2.8 s on the simulator), the most of any measured window. Scrolling drops no frames that matter (3.3 ms/s of hitches, under Apple's 5 ms/s line), so the cost is battery, not smoothness. For comparison, one streamed 5 KB reply takes 2.8 s with no hitches.

- Measure with `bun run bench --only ios --device <udid>` (see [the bench](bench.md#iphone)), and compare runs on the phone, not the simulator.
- Simulator profiles of the scroll window put most of the time in SwiftUI's AttributeGraph building layouts (`make_layout`, `swift_conformsToProtocol`), with XCUITest's accessibility snapshots another 11 to 16%. Profile on the phone with Time Profiler before changing the transcript.

## iPhone parity

The phone is for keeping work moving while away from the desk: unblocking, checking status and quick switches. Setup and long configuration stay on the web. Web paths are under `apps/app/src/web` and iPhone paths under `apps/ios/Visor`.

### Wrong today

- **@mentions.** The @ menu offers models, agents and instances, but `OutgoingMessage` sends only text, so the server ignores them. Have the server work out intent from the text, as `POST /api/chats` does with `handOffMentioned`, rather than port `messageIntent` to Swift. M.
- **New chats always use the main checkout.** `Home/NewChatComposer.swift` can't pick a worktree, so phone chats edit the checkout directly. Server ready: `NewChatSchema` mode `worktree`, `GET /api/repositories/worktrees`. S.
- **Messages on opposite sides.** The web says it applies on every device, but VisorKit doesn't decode `appearance.messageSides`. M.
- **Notifications switch.** `Settings/NotificationsView.swift` says to turn them on from the web. Server ready: `POST /api/push/apns/enabled`; keep it disabled when `push.forward` is set. S.

### To add

- Model provider sign-in and sign-out, so an expired login doesn't stall crons and chats until you're at the Mac. `ASWebAuthenticationSession` and a code field cover the flow; first-time setup stays on the web. Web: `settings/model-logins/`. Server ready: `/api/setup/models/*`. L.
- Restart a stuck linked backend, with each member's status. Web: `settings/instances/LinkSettings.tsx`. Server ready: `GET /api/link/backends`, `POST /api/link/restart`. M.
- Jira connection status in `Bot/ConnectorsView.swift`, so an empty board makes sense. Server ready: `GET /api/jira/connection`. S.
- Web search and page-reading providers, for when one runs out of credits. Server ready: `webSearchProvider`, `webFetchProvider`. S.
- Turn off a broken MCP server. Server ready: `disabledMcpServers`. S.
- Restart notice after saving a setting that needs one, such as `jiraEnabled`. Server ready: `/api/settings` returns `restartRequired`. S.
- Assigned Jira tickets on Work, with Start. Server ready: `GET /api/jira/assigned`, `POST /api/jira/:key/start`. S.
- Server warnings on the Servers page. `systemNotices` moves to the server or `packages/shared` first. S.
- Usage refresh. Server ready: `POST /api/usage/refresh`. S.
- Default calendar for new events and calendars hidden on every device. Server ready: `newEventCalendar`, `hiddenCalendars`. S.

Left on the web on purpose: workflow stages, Jira column mapping, subagents and councils, AGENTS.md, the theme editor, two-factor, passkeys, OIDC and password changes, linking and pairing instances, adding projects, backups, deploys, and Frame settings, which the frame and the desktop app already cover.

## Later features

Agree on scope before starting.

### Proactive agents

Extends crons and conversations under the existing pause switch and daily spend cap:

- Per-cron memory persisted across chats.
- Opt-in "Let an agent handle it" flag on todos and events, with a default setting. Unopted items never trigger agents.
- A triage cron starts a conversation per opted-in todo, reporting to Needs you and requiring owner approval to finish unless "Finish it if you can" is enabled.
- Events prepare ahead through their linked agent.

Todos never self-start; that violates the [product contract](north-star.md).

### Rex hosts without Visor

Removed from main on 2026-12-05 to cut SSH and socket handling the owner rarely needed; the code is on the local branch `rex-hosts`. Until then, a pane on any linked Visor reaches a host with `ssh` or `rex -S`.

- If it returns, adding a host is a deliberate step: the owner adds it from the app, confirms it, and it's saved, with Rex's `hosts.put` and `hosts.remove` keeping Rex's list in step.
- Don't list every host in Rex's list automatically. It holds duplicates, such as an auto-added `chad@atlas` beside a labelled "Atlas" for the same endpoint.

### Pane chat on machines without Visor

- For a machine without Visor, read transcripts over SSH (`tail` from an offset, `lsof` for the open transcript), with a security review. Rex alone falls short: `download_begin` has no offset and gives no version for a file changed in the last second, so an active transcript downloads whole on every check, and Rex can't report a process's open files. OpenCode's SQLite sessions can't be read either way.

### Update all instances

- Trigger a coordinated update across linked Visor instances (Settings → Instances / Linked machines) so peers can pull/install the latest release or build, drain running work, restart cleanly, and report version and sharing health back to the initiating instance instead of updating each machine manually.

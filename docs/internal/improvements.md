# Improvements and feature cleanup

Open items only. Remove finished work; Git history tracks it.

## Performance

### iPhone scroll CPU

On the owner's iPhone, six fast flicks back through the demo's 300-turn chat take 6.1 s of CPU (2.8 s on the simulator), the most of any measured window. Scrolling drops no frames that matter (3.3 ms/s of hitches, under Apple's 5 ms/s line), so the cost is battery, not smoothness. For comparison, one streamed 5 KB reply takes 2.8 s with no hitches.

- Measure with `bun run bench --only ios --device <udid>` (see [the bench](bench.md#iphone)), and compare runs on the phone, not the simulator.
- Simulator profiles of the scroll window put most of the time in SwiftUI's AttributeGraph building layouts (`make_layout`, `swift_conformsToProtocol`), with XCUITest's accessibility snapshots another 11 to 16%. Profile on the phone with Time Profiler before changing the transcript.

### Native Mac app

- **Picks from the Chrome extension are polled every two seconds** once a browser is paired. Have the server announce a waiting pick on the dashboard's stream instead.
- **The Mac baseline is old.** `apps/app/perf/baseline-mac.json` is from 2026-12-20 and knows about a third of the steps, so take a new one from quiet runs on mac-m1. The comparison names the steps it has nothing to compare with.

### Very large pull requests

- The diff travels as one JSON string, so nothing shows until all of it has arrived.

## Reliability

- **Two worktrees made in the same instant can fail.** Git reads the other's half-written `commondir` and stops with "failed to read .git/worktrees/…/commondir". Seen once in CI, and not once in 1,000 tries on a Mac with four at a time. Visor's `git worktree add` calls don't take turns per repository.

## iPhone parity

The phone is for keeping work moving while away from the desk: unblocking, checking status and quick switches. Setup and long configuration stay on the web. Web paths are under `apps/app/src/web` and iPhone paths under `apps/ios/Visor` and `packages/apple/VisorUI`. `tooling/ios/settings-parity.test.ts` classifies each web settings section as an iPhone screen or `'web'` (left on the web on purpose), and fails when a new section isn't classified.

Left on the web on purpose:

- Workflow stages, subagents and councils, and AGENTS.md.
- The theme editor, keyboard settings, and the browser and its extension.
- Two-factor, passkeys, OIDC and password changes, and linking and pairing instances.
- Adding projects, backups and deploys.
- The This computer sections (Mac app window, background, macOS permissions and simulators), which only apply to the Mac.

## Mac app parity

The native Mac app (`apps/macos/VisorMac`) should match the web feature for feature.

### Native release

- Decide whether older Macs get the Electrobun build as a second download. The release has one DMG, for macOS 27, and the install page sends older Macs to Visor for the terminal.
- Add an updater ([the plan](ios-app.md#native-mac-release)).
- Sign builds with a stable identity, so a redeploy doesn't drop the backend's Local Network permission.

### Native extras

Planned after parity, in no set order: a Share extension, and offering a just-taken screenshot in the composer. App Intents should surface through Shortcuts and Raycast rather than a Spotlight index.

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

Removed from main on 2026-12-05 (commit 1ee926ff6) to cut SSH and socket handling the owner rarely needed. Until then, a pane on any linked Visor reaches a host with `ssh` or `rex -S`.

- If it returns, adding a host is a deliberate step: the owner adds it from the app, confirms it, and it's saved, with Rex's `hosts.put` and `hosts.remove` keeping Rex's list in step.
- Don't list every host in Rex's list automatically. It holds duplicates, such as an auto-added `user@atlas` beside a labelled "Atlas" for the same endpoint.

### Pane chat on machines without Visor

- For a machine without Visor, read transcripts over SSH (`tail` from an offset, `lsof` for the open transcript), with a security review. Rex alone falls short. `download_begin` has no offset and gives no version for a file changed in the last second, so an active transcript downloads whole on every check. Rex also can't report a process's open files. OpenCode's SQLite sessions can't be read either way.

### Usage from outside Visor

The Usage page's spend and tokens graphs only count Visor's own conversations (the limit bars are account-wide already). Show work done outside Visor as its own "outside Visor" series:

- Start with the agents the owner uses: Claude Code, Codex and Pi, read from their local session logs on each machine. One small reader per agent, behind a shared shape, so another agent is one more reader and no page change.
- Skip sessions Visor started, so nothing counts twice, and have each instance report its own machine.
- Every other agent waits until someone asks for it.

### Talk to Visor on the web

Bring the Mac's Talk to Visor drawer to the web desktop. The mascot button in the top bar opens a slide-out panel with the voice conversation, hands-free switch and typed fallback. It shares the Mac's behavior rather than getting a second design.

### Panes and tiling on the web

Bring the Mac's panes to the web desktop. That means splitting the window into tiled panes of any place (chat, terminal, code, todos and the rest), the pane map and pane mode keys, and Ctrl+H/J/K/L across panes. It also means saved workspaces, and popping a pane out into its own window where the browser allows. The Mac's layout rules are Swift, in `packages/apple/VisorKit/Sources/VisorKit/Panes`, and `packages/shared/src/panes` holds only the limits and the panes tool's wire format. Give those rules one owner both can use, so the Mac and the web keep one model.

### Update all instances

- Trigger a coordinated update across linked Visor instances (Settings, Instances) instead of updating each machine by hand. Peers pull and install the latest release or build, drain running work and restart cleanly. They then report version and sharing health back to the instance that started it.

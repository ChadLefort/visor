# Improvements and feature cleanup

Open items only. Remove finished work; Git history tracks it.

## Performance

### iPhone scroll CPU

On the owner's iPhone, six fast flicks back through the demo's 300-turn chat take 6.1 s of CPU (2.8 s on the simulator), the most of any measured window. Scrolling drops no frames that matter (3.3 ms/s of hitches, under Apple's 5 ms/s line), so the cost is battery, not smoothness. For comparison, one streamed 5 KB reply takes 2.8 s with no hitches.

- Measure with `bun run bench --only ios --device <udid>` (see [the bench](bench.md#iphone)), and compare runs on the phone, not the simulator.
- Simulator profiles of the scroll window put most of the time in SwiftUI's AttributeGraph building layouts (`make_layout`, `swift_conformsToProtocol`), with XCUITest's accessibility snapshots another 11 to 16%. Profile on the phone with Time Profiler before changing the transcript.

## Later features

Agree on scope before starting.

### Proactive agents

Extends crons and conversations under the existing pause switch and daily spend cap:

- Per-cron memory persisted across chats.
- Opt-in "Let an agent handle it" flag on todos and events, with a default setting. Unopted items never trigger agents.
- A triage cron starts a conversation per opted-in todo, reporting to Needs you and requiring owner approval to finish unless "Finish it if you can" is enabled.
- Events prepare ahead through their linked agent.

Todos never self-start; that violates the [product contract](north-star.md).

### Update all instances

- Trigger a coordinated update across linked Visor instances (Settings → Instances / Linked machines) so peers can pull/install the latest release or build, drain running work, restart cleanly, and report version and sharing health back to the initiating instance instead of updating each machine manually.

### Claude artifacts in Claude Code chats

Show the claude.ai artifacts Claude Code makes in a Visor terminal chat.

- Detect: the Claude transcript reader (`apps/app/src/server/terminal-chat/adapters/claude.ts`) picks up `https://claude.ai/artifact/<id>` links from tool results and keeps each artifact's latest title and link. Match links, not tool names: in Claude Code's code mode the artifact tools are called from a script, so the transcript shows the script and its output, not an artifact tool call.
- Show: an artifact card in the chat that opens the claude.ai page in the desktop browser pane, signed in to claude.ai there, so shared data, connectors, comments and canvas artifacts all work. iPhone and web open claude.ai.
- Don't copy pages into Visor's artifact viewer. Edits often send only a change, canvas artifacts send no page, and runtime features break outside claude.ai.
- Check first that the browser pane keeps a claude.ai sign-in.

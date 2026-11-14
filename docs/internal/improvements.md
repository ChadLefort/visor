# Improvements and feature cleanup

What's still open. Done work has been removed; Git history has the earlier versions of this list.

## Needs a physical iPhone

- **Agent diff lag on mobile.** The zoom and text-inflation bug is fixed (scoped `text-size-adjust`), but some lag near the bottom of long agent diffs may remain. Check on a real device before calling it done.
- **Native paste in an empty conversation input.** Selection and paste work when the input has text. Whether the native menu reliably appears in an empty input is still unknown. One simulator run lost the selection on an empty clipboard event and never reproduced. Don't add timing hacks or a fake menu.

## Small fixes

- **PR comment identity.** A comment the owner left once showed no username or avatar. The posting path renders GitHub's returned author, and tests cover it, but the original live symptom was never reproduced. Recheck it on a real PR.

## Performance

The bench (`bun run bench --compare`) measures each of these. Prove every fix against the baseline; the nightly run on a quiet machine and the Grafana dashboard guard against regressions.

- **`/development/$key`.** It has the most blocking time (about 25 ms) and about 2,000 DOM nodes. A CPU profile shows React's first render of a dense page, with no one part dominating; the composer's editor measures layout as it mounts, which forces the page's first layout early.
- **Memory.** The bench now reports the demo server's RSS after a full GC (about 205 MB after seeding, 285 MB after streaming) and how much a page grows over ten rounds of router navigation. Fixed so far: presence pings left their answers unread, so Chrome kept every one (30 resources per ten rounds, now about 0); the head's theme script ran again on some navigations and adopted another full theme stylesheet each time (23 after ten rounds instead of 3); discord.js (about 20 MB, 450 modules) loaded with no bot set up. Remaining: heap growth of about 5.5 MB per ten rounds is mostly V8's optimized code plus about 150 KB of app objects (41 objects with `create`/`update`/`reconfigure` closures, likely an editor or overlay instance); the server's JS heap (about 70 MB) is mostly loaded code, not data. Server rendering loads react-aria, react-stately and react-aria-components as about 1,300 separate modules, which bundling them into the SSR build (`ssr.noExternal`) could shrink; better-auth (about 26 MB) and typebox, which pi-ai and pi-coding-agent still use, load at startup too. Language servers are already capped at one heavy server and close with the editor; an idle timeout while the editor stays open is the next step there.

## Later features

Agree on scope before starting each one.

### Agent VMs: Boxery and DevVM

Researched in [Agent VMs with Boxery](experiments/boxery.md): not for coding isolation, and Boxery (agent stays in Visor, VMs as tools) is the fit for parallel desktop work, on a Mac with room for a VM. Try it when a real task needs a GUI the Chrome tools can't drive.

### Proactive agents

Agents should be able to start useful work on their own instead of waiting to be told. Crons can already continue a chat, and a pause switch and daily spend cap cover crons and the heartbeat. What's left builds on the existing cron and conversation systems:

- Per-cron memory, so a cron can carry notes between its chats.
- To-dos and events get a per-item "Let an agent handle it" option, plus a setting for whether new items start with it on. Nothing runs on items that aren't opted in.
- A background triage run (a cron, for example each morning and ahead of due times) looks at opted-in open to-dos and starts a conversation for each one it can make progress on. Agents prepare by default and report in Needs you; finishing needs the owner's OK unless the item allows "Finish it if you can".
- Events can prepare ahead, such as an hour before, through the event-linked agent.

Board cards don't start themselves: that would break the [product contract](north-star.md).

## Explorations

Research notes, not plans: [Agent VMs with Boxery](experiments/boxery.md), [HeroUI instead of Visor's own controls](experiments/heroui.md) and [rebuilding the app in Rust with GPUI](experiments/rust-gpui.md).

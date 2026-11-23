# Improvements and feature cleanup

What's still open. Done work has been removed; Git history has the earlier versions of this list.

## Needs a physical iPhone

- **Agent diff lag on mobile.** The zoom and text-inflation bug is fixed (scoped `text-size-adjust`), but some lag near the bottom of long agent diffs may remain. Check on a real device before calling it done.
- **Native paste in an empty conversation input.** Selection and paste work when the input has text. Whether the native menu reliably appears in an empty input is still unknown. One simulator run lost the selection on an empty clipboard event and never reproduced. Don't add timing hacks or a fake menu.

## Small fixes

- **PR comment identity.** A comment the owner left once showed no username or avatar. The posting path renders GitHub's returned author, and tests cover it, but the original live symptom was never reproduced. Recheck it on a real PR.
- **Usage's Refresh stands alone on a phone.** Phones hide the page's heading, which leaves Refresh by itself above the cards. Move it into the top card's heading there.
- **Bot's crons filter clips its placeholder at 360 wide** ("Filter cro"). The row holds the filter, Show crons and New cron, so it needs a shorter placeholder or an icon-only Show crons.
- **Usage has no phone baseline.** The demo's usage percentages drift with the server's clock and reorder the limits (`apps/app/src/demo/models.ts`), so a capture would be nearly all mask.

## Performance

The bench (`bun run bench --compare`) measures each of these. Prove every fix against the baseline; the nightly run on a quiet machine and the Grafana dashboard guard against regressions.

- **`/development/$key`.** It has the most blocking time (about 25 ms) and about 2,000 DOM nodes. A CPU profile shows React's first render of a dense page, with no one part dominating; the composer's editor measures layout as it mounts, which forces the page's first layout early.
- **Memory.** The bench now reports the demo server's RSS after a full GC (about 205 MB after seeding, 285 MB after streaming) and how much a page grows over ten rounds of router navigation. Fixed so far: presence pings left their answers unread, so Chrome kept every one (30 resources per ten rounds, now about 0); the head's theme script ran again on some navigations and adopted another full theme stylesheet each time (23 after ten rounds instead of 3); discord.js (about 20 MB, 450 modules) loaded with no bot set up. Remaining: heap growth of about 5.5 MB per ten rounds is mostly V8's optimized code plus about 150 KB of app objects (41 objects with `create`/`update`/`reconfigure` closures, likely an editor or overlay instance); the server's JS heap (about 70 MB) is mostly loaded code, not data. Server rendering loads react-aria, react-stately and react-aria-components as about 1,300 separate modules, which bundling them into the SSR build (`ssr.noExternal`) could shrink; better-auth (about 26 MB) and typebox, which pi-ai and pi-coding-agent still use, load at startup too. Language servers are already capped at one heavy server and close with the editor; an idle timeout while the editor stays open is the next step there. Bun AOT (below) could cut the backend's memory once it ships.

## Later features

Agree on scope before starting each one.

### Agent VMs: Boxery and DevVM

Researched in [Agent VMs with Boxery](experiments/boxery.md): not for coding isolation, and Boxery (agent stays in Visor, VMs as tools) is the fit for parallel desktop work, on a Mac with room for a VM. Try it when a real task needs a GUI the Chrome tools can't drive.

### Portable settings in dotfiles

Many owners keep their tools' settings in a dotfiles repo, stowed into place. `~/.config/visor/config.json` should work that way: a stowed file, edited by hand or by Visor, that follows the owner to each machine.

Agreed so far:

- **Preferences only.** The file holds what follows the owner: theme and custom themes, sidebar layout, workflow, models, retention and Jira. Settings that only make sense on one machine (`host`, `port`, `origin`, the managed port range, the setup flags and the window look) move to a local file in the profile that dotfiles leave alone.
- **A stow link is fine.** Visor follows one link to a file the owner owns that others can read but not write. Git checks files out as 0644, and the file holds no secrets, which stay in the database.
- **JSONC, comments kept.** Owners edit it by hand, so Visor patches only the values it changes and leaves comments and order alone.

The backend stays the one owner of settings, and the file becomes a second way in and out. The backend watches the file, so an edit in an editor or a `git pull` applies live through the same change events open pages, the wall frame, Home Assistant and linked instances already follow. A change from the app, the CLI, the menu or a linked instance goes back through the link. Visor writes a temporary file beside the real one and renames it onto that file, so the link survives and the dotfiles repo shows a diff. The CLI reads settings and the theme through the backend, so it needs no change of its own.

What stands in the way today:

- `apps/app/src/server/settings/file-settings.ts` reads and writes the file through `private-files.ts`, which uses `lstat` and requires a regular file with one link, owned by the owner and readable by no one else. A stow link fails with "Private local storage is unsafe", and so does a 0644 copy. Saving renames a temporary file over the path, which would replace a link.
- The file mixes portable and machine-only settings under one `settings` key.
- Appearance isn't in the file at all. It's the `durable.appearance` owner doc in the database (`apps/app/src/server/appearance/appearance.ts`), which the frame and Home Assistant watch with `watchAppearance` and linked instances share. Moving it means a one-time copy out of that doc, and a file-backed store that fires the same events.

It also fixes a launch flash. The native window fill (`electrobun-host.ts`), the desktop launch page (`apps/app/src/desktop/launch-page.ts`) and the launch intro (`apps/app/src/web/pwa/launch-intro.ts`) paint One Dark's panel color, `LAUNCH_BACKGROUND`, until the app's cached theme loads, so an owner with a light theme sees dark first, then a fade through grey. With the theme in the file, the desktop host reads it as the window opens and paints the theme's panel and accent from the first frame. Without this work, a smaller fix: the page sends the host its theme's panel and accent whenever it draws a theme for real, and the host saves them beside `desktop-window.json` for the next launch.

### Basic Git in Visor

Some owners will want everyday Git without leaving Visor. Chad's own habit is lazygit or asking an agent, so this sits behind the iPhone sites viewer in priority.

- **Changes:** this worktree's files as staged and unstaged, staged or unstaged per file or per change inside a file, then a commit message and Commit.
- **History:** the branch's commits as a list with a simple graph. A commit opens in the diff viewer the app already has.
- **Both apps:** a pane on the web, hosted by the iPhone app as the diff viewer is, with native chrome and sheets.

Pierre has no Git package: `@pierre/diffs` and `@pierre/trees` draw what Visor's server reads from Git, which it already runs for diffs and worktrees. The server owns every Git action, through the same sandbox and owner checks as an agent's Git tools.

### Proactive agents

Agents should be able to start useful work on their own instead of waiting to be told. Crons can already continue a chat, and a pause switch and daily spend cap cover crons and the heartbeat. What's left builds on the existing cron and conversation systems:

- Per-cron memory, so a cron can carry notes between its chats.
- Todos and events get a per-item "Let an agent handle it" option, plus a setting for whether new items start with it on. Nothing runs on items that aren't opted in.
- A background triage run (a cron, for example each morning and ahead of due times) looks at opted-in open todos and starts a conversation for each one it can make progress on. Agents prepare by default and report in Needs you; finishing needs the owner's OK unless the item allows "Finish it if you can".
- Events can prepare ahead, such as an hour before, through the event-linked agent.

Todos don't start themselves: that would break the [product contract](north-star.md).

## Explorations

Research notes, not plans: [Agent VMs with Boxery](experiments/boxery.md).

**Bun AOT.** Announced in October 2026 and not in Bun 1.4.5: `bun build --compile --aot` compiles TypeScript to machine code. Typed objects become fixed structs, references take 4 bytes instead of 8, and closures keep only what they use; the TypeScript compiler's peak memory fell 21%. Code without types gets no faster, and most of the backend's heap is untyped library code. It also builds a standalone executable with its own runtime, so it only helps the download if that executable becomes the app's one Bun: the Electrobun host and `bin/visor` would run on it with `BUN_BE_BUN=1`, which needs Electrobun to accept a custom runtime. Revisit once AOT is stable.

### iPhone widgets, controls and Shortcuts

Drawn on the [Visor iOS canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf#artboard-Widgets). The owner rarely uses these, but many owners will.

- **Interactive widgets.** Needs you with Approve and Answer buttons (Face ID before Approve), a run with its stage ring, and Ask Visor. Built on WidgetKit with App Intent buttons, beside the Needs you and Working widgets the app already has.
- **More controls.** A Needs you count and New chat, beside Ask Visor and Talk to Visor.
- **Shortcuts.** Results the Siri intents hand on to the next action, and parameter summaries.

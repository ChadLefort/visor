# Improvements and feature cleanup

What's still open. Done work comes off this list; Git history keeps it.

## Needs a physical iPhone

- **Agent diff lag.** Long agent diffs may still lag near the bottom. Check on a real device.
- **Native paste in an empty conversation input.** Unknown whether the native menu reliably appears there. Don't add timing hacks or a fake menu.

## Small fixes

- **PR comment identity.** A comment once showed no username or avatar. Tests cover the posting path, but the live symptom never reproduced. Recheck on a real PR.
- **Usage's Refresh stands alone on a phone**, since phones hide the heading. Move it into the top card's heading there.
- **Bot's crons filter clips its placeholder at 360 wide** ("Filter cro"). Shorten it or make Show crons icon-only.
- **Usage has no phone baseline.** The demo's percentages drift with the clock and reorder the limits (`apps/app/src/demo/models.ts`).

## Performance

Prove every fix with `bun run bench --compare` against the baseline.

- **`/development/$key`** has the most blocking time (about 25 ms) and about 2,000 DOM nodes. The profile is React's first render of a dense page, and the composer's editor forces an early layout as it mounts.
- **Memory.** Pages grow about 5.5 MB per ten router rounds, mostly V8 code plus about 150 KB of app objects with `create`/`update`/`reconfigure` closures, likely an editor or overlay. Leads:
  - Bundle react-aria, react-stately and react-aria-components into the SSR build (`ssr.noExternal`); they load as about 1,300 modules.
  - better-auth (about 26 MB) and typebox, still used by pi-ai and pi-coding-agent, load at startup.
  - An idle timeout for language servers while the editor stays open.

## Later features

Agree on scope before starting each one.

### Agent VMs: Boxery and DevVM

[Agent VMs with Boxery](experiments/boxery.md): not for coding isolation. Boxery fits parallel desktop work, on a Mac with room for a VM. Try it when a real task needs a GUI the Chrome tools can't drive.

### Portable settings in dotfiles

`~/.config/visor/config.json` should work as a stowed dotfile, edited by hand or by Visor. Agreed:

- **Preferences only.** Theme, sidebar, workflow, models, retention and Jira. Machine-only settings (`host`, `port`, `origin`, the managed port range, setup flags, window look) move to a local file in the profile.
- **A stow link is fine.** Follow one link to a file the owner owns that others can read but not write. Secrets stay in the database.
- **JSONC, comments kept.** Patch only changed values. Write a temporary file and rename it onto the link's target, so the link survives.
- **The backend stays the one owner.** It watches the file, so an edit or `git pull` applies live through the existing change events.

In the way today:

- `file-settings.ts` goes through `private-files.ts`, which requires a regular, single-link, owner-only file, so a stow link or a 0644 copy fails with "Private local storage is unsafe". Saving would replace a link.
- The file mixes portable and machine-only settings under one key.
- Appearance is the `durable.appearance` doc in the database, which the frame, Home Assistant and linked instances watch. Moving it needs a one-time copy and a file-backed store with the same events.

It also fixes a launch flash: the window, launch page and intro paint One Dark's `LAUNCH_BACKGROUND` until the theme loads. A smaller fix without this work: the page sends the host its theme's panel and accent, saved beside `desktop-window.json` for the next launch.

### Basic Git in Visor

Behind the iPhone sites viewer in priority.

- **Changes.** staged and unstaged files, staging per file or per change, then Commit.
- **History.** commits with a simple graph, each opening in the existing diff viewer.
- **Both apps.** a web pane the iPhone app hosts, as it does the diff viewer.

The server owns every Git action, through the same sandbox and owner checks as an agent's Git tools. Pierre has no Git package.

### Proactive agents

Builds on crons and conversations. The pause switch and daily spend cap already cover crons and the heartbeat.

- Per-cron memory carried between its chats.
- A per-item "Let an agent handle it" option on todos and events, with a setting for the default. Nothing runs on items not opted in.
- A triage cron starts a conversation for each opted-in todo it can move. Agents prepare and report in Needs you; finishing needs the owner's OK unless the item allows "Finish it if you can".
- Events can prepare ahead through the event-linked agent.

Todos never start themselves; that would break the [product contract](north-star.md).

### iPhone widgets, controls and Shortcuts

Drawn on the [Visor iOS canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf#artboard-Widgets).

- **Interactive widgets.** Needs you with Approve (behind Face ID) and Answer, a run with its stage ring, and Ask Visor.
- **More controls.** a Needs you count and New chat.
- **Shortcuts.** Siri intents' results handed to the next action, and parameter summaries.

## Explorations

**Bun AOT.** `bun build --compile --aot` isn't in Bun 1.4.5. It speeds typed code only, and most of the backend's heap is untyped library code. It helps the download only if its executable becomes the app's one Bun, which needs Electrobun to accept a custom runtime. Revisit once it's stable.

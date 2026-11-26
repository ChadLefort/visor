# Improvements and feature cleanup

Open items only. Remove finished work; Git history tracks it.

## Needs a physical iPhone

- **Agent diff lag.** Long diffs may still lag near the bottom; verify on hardware.
- **Native paste in an empty conversation input.** Verify whether the native paste menu reliably opens. Do not add timing hacks or a custom menu.

## Small fixes

- **PR comment identity.** One comment appeared without username or avatar. Posting tests pass, but the live bug didn't reproduce; recheck on a real PR.
- **Usage Refresh on phones.** Phones hide the page heading, leaving Refresh orphaned; move it into the top card heading.
- **Bot crons filter at 360 px.** Placeholder clips ("Filter cro"); shorten it or make Show crons icon-only.
- **Usage phone baseline.** Demo percentages drift with the clock and reorder limits (`apps/app/src/demo/models.ts`).

## Performance

Verify every change with `bun run bench --compare` against the baseline.

- **`/development/$key`.** Highest blocking time (~25 ms) and ~2,000 DOM nodes, driven by React's initial render and the composer editor forcing early layout on mount.
- **Memory.** Pages grow ~5.5 MB per 10 router rounds, mostly V8 code plus ~150 KB of app objects retaining `create`/`update`/`reconfigure` closures (likely an editor or overlay). Leads:
  - Bundle `react-aria`, `react-stately`, and `react-aria-components` into SSR (`ssr.noExternal`); they currently load ~1,300 modules.
  - `better-auth` (~26 MB) and `typebox` (used by `pi-ai` and `pi-coding-agent`) load eagerly at startup.
  - Add an idle timeout for language servers while the editor stays open.

## Later features

Agree on scope before starting.

- **Git commit composer and staging polish.** Always show a composer-styled commit box at the bottom of Changes (matching the main composer with Vim motions and focus-ring mode styling like other Vim inputs, no extra Vim badge; a sparkle button + model picker to draft a commit message from the staged diff; and direct Commit alongside Ask Visor to commit; plus manual commit and message generation on iOS). Also single-hunk staging and end-to-end verification of conflict Continue and "Ask Visor to resolve", only if warranted.
- **"Against a commit" on detached HEAD.** The phone commit picker lists HEAD alongside `main` and upstream because server focus accepts only named refs.

### Agent VMs: Boxery and DevVM

See [Agent VMs with Boxery](experiments/boxery.md). Not for coding isolation; evaluate Boxery for parallel desktop work on a Mac with headroom when Chrome tools aren't enough.

### Proactive agents

Extends crons and conversations under the existing pause switch and daily spend cap:

- Per-cron memory persisted across chats.
- Opt-in "Let an agent handle it" flag on todos and events, with a default setting. Unopted items never trigger agents.
- A triage cron starts a conversation per opted-in todo, reporting to Needs you and requiring owner approval to finish unless "Finish it if you can" is enabled.
- Events prepare ahead through their linked agent.

Todos never self-start; that violates the [product contract](north-star.md).

### iPhone widgets, controls and Shortcuts

Designed on the [Visor iOS canvas](https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf#artboard-Widgets):

- **Interactive widgets.** Needs you with Face ID Approve and Answer, active run with stage ring, and Ask Visor.
- **More controls.** Needs you count and New chat.
- **Shortcuts.** Pass Siri intent results to subsequent actions, plus parameter summaries.

## Explorations

- **Bun AOT.** `bun build --compile --aot` is absent in Bun 1.4.5, accelerates typed code only (most backend heap is untyped library code), and saves download size only if Electrobun accepts a custom Bun runtime. Revisit once stable.

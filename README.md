<p align="center">
  <img alt="Visor: your local development agent, walking each item through Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit" src="apps/site/src/assets/images/banner@2x.png" width="100%">
</p>

<p align="center">
  Visor is a local development dashboard that walks Jira tickets and Kanban tasks through
  <strong>Research → Branch → Reproduce → Implement → Validate → Review → Publish → Babysit</strong>,
  with one <a href="https://pi.dev">Pi</a> agent per item.
</p>

<p align="center">
  <a href="https://www.youtube.com/watch?v=DRUyw0sQ750">
    <img alt="Watch the Visor tour on YouTube: &quot;One conversation per item&quot; over TEST-436 in Development" src="packages/brand/media/tour-thumbnail.jpg" width="640">
  </a>
  <br>
  <a href="https://www.youtube.com/watch?v=DRUyw0sQ750">Watch the tour on YouTube</a> · <a href="https://www.youtube.com/watch?v=UkMTBYWaXek">Why I built it</a> · <a href="https://visor.chadlefort.com">visor.chadlefort.com</a> · <a href="https://visor.chadlefort.com/docs/">Docs</a>
</p>

Each item stays in one conversation. Manual mode pauses after each stage for your approval; Auto continues until blocked. Workflow agents never merge a pull request or push the default branch. You can merge from the app yourself.

Visor also has plain chats, projects, crons, a Board, a code editor, and GitHub and Jira pages.

Read [how Visor works](https://visor.chadlefort.com/docs/getting-started/how-visor-works/) for the workflow and its limits.

## Install

Download the app from the [latest release](../../releases/latest): a DMG for macOS on Apple silicon, and `.deb`, `.rpm` and Arch packages for Linux on x86-64. Each download has a `.sha256` beside it to check with `sha256sum -c`.

- [macOS](https://visor.chadlefort.com/docs/install/macos/): open the DMG and drag Visor to Applications. The app is signed ad hoc, not with an Apple Developer ID, and isn't notarized, so the first launch needs **Open Anyway** in System Settings, Privacy & Security, and macOS asks for its permissions again after each update. See [how the Mac app is signed](https://visor.chadlefort.com/docs/install/macos/#how-the-mac-app-is-signed).
- [Linux](https://visor.chadlefort.com/docs/install/linux/): install the package with your distro's package manager, then open Visor from your app menu.
- [Wall frame](https://visor.chadlefort.com/docs/frame/overview/#install-the-app): each release also has `Visor-Frame-<version>.apk`, the Android app for a wall photo frame. Install it with `adb install -r`, then pair it from Settings, Frame.

You need `git`; `gh` and `jira` are optional. First launch walks you through your profile, theme, model sign-in, tools, Jira, skills and folders. See [first launch](https://visor.chadlefort.com/docs/install/first-launch/) and [model providers](https://visor.chadlefort.com/docs/connect/models/).

## Run from a checkout

You need `git`, and Bun's canary until Bun 1.4.4 ships: install [Bun](https://bun.sh), then run `bun upgrade --canary`. On Linux, run `bun run setup` first: a browser there always signs in with a password, and setup creates the owner account.

```sh
bun install --frozen-lockfile
bun run cli:build
bun run dev --open
```

On macOS, `--open` opens http://127.0.0.1:3141 and signs in with this Mac's device key. On Linux, leave out `--open`, then open that address and sign in.

First-run setup asks for your projects. Change them later in Settings, Projects. Visor uses its own built or bundled `visor`, plus your existing `jira` and `gh` logins and the model sign-ins Pi keeps in `~/.pi/agent/auth.json`.

For a safe demo with fixture data and no real services, run `bun run dev:demo`. See [run from source](https://visor.chadlefort.com/docs/install/from-source/) for services and LAN sharing.

## How it works

- Each item is one Pi Durable conversation. Its stage, mode and results live in a document on that conversation. See `apps/app/src/server/workflow`.
- The agent ends each stage with `stage_report`. In Manual the app pauses for approval; in Auto the tool hands the agent the next stage's instructions. A blocked stage waits for your reply.
- `prepare_workspace` creates a worktree through the CLI, installs dependencies, starts dev servers and moves the agent into it. See `apps/app/src/server/workspaces/managed.ts`.
- The guard in `apps/app/src/server/workflow/guard.ts` keeps Research and Branch read-only and requires a worktree for edits. It blocks merges and default-branch pushes, and limits Jira writes to the Publish and Babysit handoff.
- Pi Durable owns persistence, recovery and cancellation.

## Checks

```sh
bun run format:spacing && bun run format
bun run check
bun run test
```

## Docs

The user docs live at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/), with their source in [`apps/site`](apps/site/README.md#the-docs).

- [Getting started](https://visor.chadlefort.com/docs/getting-started/introduction/): what Visor is, how it works and your first chat.
- [Install](https://visor.chadlefort.com/docs/install/macos/): macOS, Linux, running from source, first launch and signing in.
- [Integrations](https://visor.chadlefort.com/docs/connect/tokens/): where each integration's token or key comes from, then model providers, GitHub, Jira and the optional connectors.
- [Using Visor](https://visor.chadlefort.com/docs/using/conversations/): conversations, code, review, planning and the bot.
- [Settings and machines](https://visor.chadlefort.com/docs/settings/settings/): settings, the desktop app, instances and the `visor` CLI.
- [Troubleshooting](https://visor.chadlefort.com/docs/troubleshooting/): common failures and what to do.

Contributing: [contributor docs](docs/internal/README.md), [design](DESIGN.md) and the [changelog](CHANGELOG.md).

## Built on

- [Pi](https://github.com/earendil-works/pi) and [Pi Durable](https://github.com/earendil-works/pi/tree/main/packages/durable), the agent and the durable runtime under every conversation, by Mario Zechner and Earendil, MIT.
- [Electrobun](https://electrobun.dev) for the desktop app, [TanStack Start](https://tanstack.com/start), [React Aria](https://react-spectrum.adobe.com/react-aria/) and [Bun](https://bun.sh).

Third-party licenses ship with each download and are summed up in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## About this project

<p align="center">
  <a href="https://www.youtube.com/watch?v=UkMTBYWaXek">
    <img alt="Watch &quot;Why I built Visor&quot; on YouTube" src="packages/brand/media/intro-thumbnail.jpg" width="480">
  </a>
</p>

Visor is my personal development tool. I use it every day for my own work. The services and integrations it connects to are the ones I use myself.

It was built with heavy use of AI. I direct it, test it and use it daily, and I care about its quality and its performance. There are probably bugs. If you find one, please open an issue. I want to fix it, and I plan to keep making Visor better.

## License

[MIT](LICENSE).

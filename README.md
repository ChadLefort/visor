<p align="center">
  <img alt="Visor: your local development agent, walking each item through Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit" src="apps/site/src/assets/images/banner@2x.png" width="100%">
</p>

<p align="center">
  Visor is your local development agent. It walks tasks from research to green pull requests, through
  <strong>Research → Branch → Reproduce → Implement → Validate → Review → Publish → Babysit</strong>,
  with one <a href="https://pi.dev">Pi</a> agent conversation per task.
</p>

<p align="center">
  <a href="https://www.youtube.com/watch?v=frw02vHWHIE">
    <img alt="Watch the Visor tour on YouTube: &quot;One conversation per item&quot; over TEST-436 in Development" src="packages/brand/media/tour-thumbnail.jpg" width="640">
  </a>
  <br>
  <a href="https://www.youtube.com/watch?v=frw02vHWHIE">Watch the tour on YouTube</a> · <a href="https://www.youtube.com/watch?v=Y-Fb-2DcvUE">Why I built it</a> · <a href="https://visor.chadlefort.com">visor.chadlefort.com</a> · <a href="https://visor.chadlefort.com/docs/">Docs</a>
</p>

Manual mode pauses after each stage for your approval, and Auto continues until blocked. Workflow agents never merge a pull request or push the default branch. You can merge from the app yourself.

Visor also has plain chats, projects, todos, crons, a code editor and GitHub pages.

Read [how Visor works](https://visor.chadlefort.com/docs/getting-started/how-visor-works/) for the workflow and its limits.

## Install

Download from the [latest release](../../releases/latest) (macOS Apple silicon DMG, or `.deb`, `.rpm` and Arch packages for Linux x86-64). Verify any download against its `.sha256` file with `sha256sum -c`.

- [macOS](https://visor.chadlefort.com/docs/install/macos/): drag Visor from the DMG to Applications, or run `brew install --cask chadlefort/visor/visor`. Releases are Developer ID signed and notarized, so updates keep macOS permissions. See [how the Mac app is signed](https://visor.chadlefort.com/docs/install/macos/#how-the-mac-app-is-signed).
- [Linux](https://visor.chadlefort.com/docs/install/linux/): install with your distro's package manager, then launch Visor from your app menu.
- [Wall frame](https://visor.chadlefort.com/docs/frame/overview/#install-the-app): install `Visor-Frame-<version>.apk` with `adb install -r`, then pair it from Settings, Frame.

You need `git`. `gh` and `jira` are optional. First launch walks through profile, theme, model sign-in, tools, Jira, skills and project directories. See [first launch](https://visor.chadlefort.com/docs/install/first-launch/) and [model providers](https://visor.chadlefort.com/docs/connect/models/).

## Run from a checkout

Install `git` and [Bun](https://bun.sh) 1.5.0 or later. On Linux, run `bun run setup` first to create the owner password account.

```sh
bun install --frozen-lockfile
bun run cli:build
bun run dev --open
```

On macOS, `--open` opens http://127.0.0.1:3141 and signs in with your Mac's device key. On Linux, omit `--open` and sign in at that address in your browser.

Visor uses its own built `visor` CLI, your existing `jira` and `gh` logins, and Pi's model sign-ins in `~/.pi/agent/auth.json`. Run `bun run dev:demo` for a safe demo with fixture data and no live services. See [run from source](https://visor.chadlefort.com/docs/install/from-source/) for background services and LAN sharing.

## How it works

- Each task is one Pi Durable conversation, with its stage, mode and results stored on that conversation (`apps/app/src/server/workflow`).
- The agent finishes each stage with `stage`. Manual mode pauses for approval; Auto mode advances to the next stage. A blocked stage waits for your reply.
- `prepare_workspace` creates a worktree via the CLI, installs dependencies, starts dev servers and moves the agent into it (`apps/app/src/server/workspaces/managed.ts`).
- `apps/app/src/server/workflow/guard.ts` keeps Research and Branch read-only, requires a worktree for edits, blocks merges and default-branch pushes, and limits Jira writes to the Publish and Babysit handoff.
- Pi Durable handles persistence, recovery and cancellation.

## Checks

```sh
bun run format:spacing && bun run format
bun run check
bun run test
```

## Docs

User docs live at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/), sourced from [`apps/site`](apps/site/README.md#the-docs).

- [Getting started](https://visor.chadlefort.com/docs/getting-started/introduction/): what Visor is, how it works and your first chat.
- [Install](https://visor.chadlefort.com/docs/install/macos/): macOS, Linux, running from source, first launch and signing in.
- [Integrations](https://visor.chadlefort.com/docs/connect/tokens/): tokens, model providers, GitHub, Jira and optional connectors.
- [Using Visor](https://visor.chadlefort.com/docs/using/conversations/): conversations, code, review, planning and the bot.
- [Settings and machines](https://visor.chadlefort.com/docs/settings/settings/): settings, the desktop app, instances and the `visor` CLI.
- [Troubleshooting](https://visor.chadlefort.com/docs/troubleshooting/): common failures and fixes.

For contributors: [contributor docs](docs/internal/README.md), [design](DESIGN.md) and the [changelog](CHANGELOG.md).

## Built on

- [Pi](https://github.com/earendil-works/pi) and [Pi Durable](https://github.com/earendil-works/pi/tree/main/packages/durable) by Mario Zechner and Earendil (MIT).
- [Electrobun](https://electrobun.dev), [TanStack Start](https://tanstack.com/start), [React Aria](https://react-spectrum.adobe.com/react-aria/) and [Bun](https://bun.sh).
- [devvm](https://devvm.dev) by [w3cj](https://github.com/w3cj) (MIT) for VMs, which you install separately.

Third-party licenses ship with each download and are summarized in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## About this project

<p align="center">
  <a href="https://www.youtube.com/watch?v=Y-Fb-2DcvUE">
    <img alt="Watch &quot;Why I built Visor&quot; on YouTube" src="packages/brand/media/intro-thumbnail.jpg" width="480">
  </a>
</p>

Visor is my personal development tool. I use it every day for my own work. The services and integrations it connects to are the ones I use myself.

It was built with heavy use of AI. I direct it, test it and use it daily, and I care about its quality and its performance. There are probably bugs. If you find one, please open an issue. I want to fix it, and I plan to keep making Visor better.

## License

[MIT](LICENSE).

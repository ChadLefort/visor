<p align="center">
  <a href="https://visor.chadlefort.com">
    <img alt="Visor: work with your agents side by side" src="apps/site/src/assets/images/banner@2x.png" width="100%">
  </a>
</p>

<p align="center">
  Visor takes tasks from research to green pull requests, on the model accounts you already have.
  <br>
  Mac, Windows (WSL), Linux, iPhone and the terminal, all on the same chats.
</p>

<p align="center">
  <a href="https://visor.chadlefort.com">Site</a> · <a href="https://visor.chadlefort.com/docs/">Docs</a> · <a href="https://www.youtube.com/watch?v=zLwgP19srZ4">Watch the tour</a> · <a href="https://www.youtube.com/watch?v=-MimWBgCVzg">Why I built it</a>
</p>

<p align="center">
  <img alt="Visor's Mac app: a chat working on a ticket, beside the page it's changing" src="apps/site/src/media/app/pick-one-dark.webp" width="100%">
</p>

- **Panes.** In the Mac app, open anything beside anything. Chats, files, terminals and the browser split the window, or take a tab of their own. Split, move and resize them with your keyboard or your mouse.
- **Terminals.** Your [Rex](https://www.superlogical.com/rex) sessions from all your machines, as panes beside the chat in the Mac app and on your iPhone. [Watch a clip](https://visor.chadlefort.com/docs/using/conversations/#rex). Rex is by [Mitchell Hashimoto](https://github.com/mitchellh) and the team at Superlogical.
- **Workflows.** Eight stages for a ticket, three for a small fix, one for research, or your own. Each stage waits for your OK, or runs on Auto.
- **Orchestrate.** Big work splits up across the models and machines you pick, then comes back as one.
- **VMs.** Run a chat or ticket in a VM, with its own checkout and dev servers. [Watch a bad npm package](https://visor.chadlefort.com/docs/using/vms/#run-a-chat-in-a-vm) find no keys in one. They run on [devvm](https://devvm.dev) by [CJ Reynolds](https://github.com/w3cj).
- **Sidebar.** It changes with where you are: projects and their chats in Work, pull requests in GitHub, files in Code, the changed files in a review.
- **Needs you.** One list of what's waiting on you, at the top of that sidebar. Answer it there and it clears.
- **iPhone.** The same chats in your pocket. TestFlight soon.

There's also a code editor, a git graph, dev tools, emulators, crons, memory, GitHub and Jira pages and a chat for the terminal.

Read [how Visor works](https://visor.chadlefort.com/docs/getting-started/how-visor-works/) for the workflow and its limits.

## Install

Download from the [latest release](../../releases/latest) (a DMG for macOS 27 on Apple silicon, a zip for Windows 11 on x64, `.deb`, `.rpm` and Arch packages for Linux x86-64, or Visor for the terminal). Verify any download against its `.sha256` file with `sha256sum -c`.

- [macOS](https://visor.chadlefort.com/docs/install/macos/): open `Visor-<version>.dmg` and drag Visor to Applications, or run `brew install --cask chadlefort/visor/visor`. Releases are Developer ID signed and notarized, so updates keep macOS permissions. See [how the Mac app is signed](https://visor.chadlefort.com/docs/install/macos/#how-the-mac-app-is-signed).
- [Linux](https://visor.chadlefort.com/docs/install/linux/): install with your distro's package manager, then launch Visor from your app menu.
- [Windows (WSL)](https://visor.chadlefort.com/docs/install/windows/): Visor runs in WSL, and the Windows app installs WSL if you don't have it. Run `winget install ChadLefort.Visor`, or extract the zip and open `Visor-Setup.exe`. The files aren't signed, so check the zip first.
- [Terminal](https://visor.chadlefort.com/docs/install/terminal/): Visor without the desktop app, for macOS and Linux, or for a server without a screen. Run `brew install --cask chadlefort/visor/visor-cli`, or unpack the download.
- [Wall frame](https://visor.chadlefort.com/docs/frame/overview/#install-the-app): install `Visor-Frame-<version>.apk` with `adb install -r`, then pair it from Settings, Frame.

You need `git`. `gh` is optional, and Jira takes an API token. First launch walks through profile, theme, model sign-in, tools, projects, Jira and skills, and the Mac app adds a step for macOS permissions. See [first launch](https://visor.chadlefort.com/docs/install/first-launch/) and [model providers](https://visor.chadlefort.com/docs/connect/models/).

## Run from a checkout

Install `git` and [Bun](https://bun.sh) 1.5.0 or later. On Linux, run `bun run setup --no-voice` first to build Visor and create the owner password account. Without `--no-voice` it also installs the voice tools (ffmpeg, Piper and whisper.cpp), which can ask for your `sudo` password.

```sh
bun install --frozen-lockfile
bun run cli:build
bun run dev --open
```

On macOS, `--open` opens http://127.0.0.1:3141 and signs in with your Mac's device key. On Linux, omit `--open` and sign in at that address in your browser.

Visor uses its own built `visor` CLI, your existing `gh` login, and Pi's model sign-ins in `~/.pi/agent/auth.json`. Run `bun run dev:demo` for a safe demo with fixture data and no live services. See [run from source](https://visor.chadlefort.com/docs/install/from-source/) for background services and LAN sharing.

## How it works

- Each task is one [Pi Durable](https://pi.dev/durable) conversation, with its stage, mode and results stored on that conversation (`apps/app/src/server/workflow`).
- The agent finishes each stage with `stage`. Manual mode pauses for approval; Auto mode advances to the next stage. A blocked stage waits for your reply.
- `prepare_workspace` creates a worktree via the CLI, installs dependencies, starts dev servers and moves the agent into it (`apps/app/src/server/workspaces/managed.ts`).
- `apps/app/src/server/workflow/guard.ts` keeps Research and Branch read-only, requires a worktree for edits, blocks merges and default-branch pushes, and limits Jira writes to the Publish and Babysit handoff.
- Pi Durable handles persistence, recovery and cancellation, so a chat goes on where it stopped. It and Pi are by [Mario Zechner](https://github.com/badlogic), [Armin Ronacher](https://github.com/mitsuhiko) and the team at [Earendil](https://github.com/earendil-works), and Visor wouldn't exist without them.

## Checks

```sh
bun run format:spacing && bun run format
bun run check
bun run test
```

`bun install` adds a commit hook that runs `bun run check`. It skips what this computer has no tools for, such as [Fallow](https://github.com/fallow-rs/fallow) (`bun add --global fallow@3.46.0`) or Xcode, and says so.

## Docs

User docs live at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/), sourced from [`apps/site`](apps/site/README.md#the-docs).

- [Getting started](https://visor.chadlefort.com/docs/getting-started/introduction/): what Visor is, how it works and your first chat.
- [Install](https://visor.chadlefort.com/docs/install/macos/): macOS, Linux, Windows, running from source, first launch and signing in.
- [Integrations](https://visor.chadlefort.com/docs/connect/tokens/): tokens, model providers, GitHub, Jira and optional connectors.
- [Using Visor](https://visor.chadlefort.com/docs/using/conversations/): conversations, code, review, planning and the bot.
- [Settings and machines](https://visor.chadlefort.com/docs/settings/settings/): settings, the desktop app, instances and the `visor` CLI.
- [Troubleshooting](https://visor.chadlefort.com/docs/troubleshooting/): common failures and fixes.

For contributors: [contributor docs](docs/internal/README.md), [design](DESIGN.md) and the [changelog](CHANGELOG.md).

## Built on

- [Pi](https://github.com/earendil-works/pi) and [Pi Durable](https://github.com/earendil-works/pi/tree/main/packages/durable) by Mario Zechner, Armin Ronacher and Earendil (MIT), for every chat and every run.
- [Rex](https://www.superlogical.com/rex) by Mitchell Hashimoto and the Superlogical team for terminal sessions, which you install separately.
- [Ghostty](https://github.com/ghostty-org/ghostty)'s terminal library by Mitchell Hashimoto and its contributors (MIT), for terminals in the Mac and iPhone apps.
- [Electrobun](https://electrobun.dev), [TanStack Start](https://tanstack.com/start), [React Aria](https://react-spectrum.adobe.com/react-aria/) and [Bun](https://bun.sh).
- [devvm](https://devvm.dev) by CJ Reynolds (MIT) for VMs, which you install separately.

Third-party licenses ship with each download and are summarized in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## About this project

<p align="center">
  <a href="https://www.youtube.com/watch?v=zLwgP19srZ4"><img alt="Watch the Visor tour on YouTube" src="packages/brand/media/tour-thumbnail.jpg" width="49%"></a>
  <a href="https://www.youtube.com/watch?v=-MimWBgCVzg"><img alt="Watch &quot;Why I built Visor&quot; on YouTube" src="packages/brand/media/intro-thumbnail.jpg" width="49%"></a>
</p>

Visor is my personal development tool. I use it every day for my own work. The services and integrations it connects to are the ones I use myself.

It was built with heavy use of AI. I direct it, test it and use it daily, and I care about its quality and its performance. There are probably bugs. If you find one, please open an issue. I want to fix it, and I plan to keep making Visor better.

## License

[MIT](LICENSE), except other companies' logos and characters, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

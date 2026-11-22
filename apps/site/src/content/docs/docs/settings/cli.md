---
title: The visor CLI
description: Use Visor's own command-line tool in your terminal for worktrees, GitHub, AI usage and dev servers.
---

`visor` is Visor's command-line tool. The app uses it to prepare worktrees and run dev servers for each task, through `visor managed`. You can use the same binary in your own terminal for worktrees, pull requests, AI usage and the dev servers on your machine.

The desktop app carries its own `visor`, and a checkout builds one. Visor always runs that copy, or [your own](#using-your-own-visor) when you name it, never another `visor` it finds on your PATH.

## Put it on your PATH

From the desktop app, choose **Use in Terminal too** beside `visor` in setup's Tools step. After setup, Settings, Account, **Run setup again** gets back to it. It links `~/.local/bin/visor` to the copy inside the app, so it follows app updates. It never replaces an existing `~/.local/bin/visor`. If your terminal doesn't search `~/.local/bin` yet, setup shows the line to add to your shell profile:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

From a checkout, build it and link it:

```sh
bun run cli:build
bun run cli:install      # links apps/cli/dist/visor into ~/.local/bin
bun run cli:uninstall    # removes only this checkout's link
```

Set `BIN_DIR` to link it somewhere else. Open a new terminal window, then run `visor` for the terminal UI or `visor --help` for its commands. To remove the app's link, delete `~/.local/bin/visor`.

To let `visor wt create` move your shell into the new worktree when you're not in Herdr or tmux, source the wrapper from your checkout in your shell profile:

```sh
source ~/development/visor/apps/cli/bin/visor-wrapper.sh
```

## Terminal UI

`visor` without a command plays a short splash, which any key skips, and opens Home. A rail of sections sits beside a pane: Home, GitHub, Worktrees, AI usage and Tools.

- Home shows what needs you from your pull requests and review requests, the worktrees running with their ports, and each provider's fullest usage window. Each part loads and fails on its own.
- `j` and `k` move along the rail, and each section's letter opens it. `Enter`, `l`, `Tab` or `Ctrl-L` move into the pane, and `Ctrl-H` or `Tab` come back. Backing out of a section's first view returns to the rail.
- `Space` or `?` shows the leader keys, which work everywhere. Each view shows its own keys on one line. `q` on the rail quits, as does `Ctrl-C` anywhere.
- Under 80 columns or 20 rows, the rail becomes a menu and the views take the whole width.
- A command that opens a view, such as `visor usage`, shows it on its own, without the rail.

The terminal UI wears the theme you chose in Visor, custom themes included, and One Dark while Visor isn't running. Tools, Theme (`Space t t`) picks a theme and saves it to Visor, so the app changes too. Icons need a Nerd Font. The provider marks need Nerd Fonts 3.5.1 or later.

## Commands

`visor --help` and `visor <command> --help` list everything.

| Command                                                      | What it does                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------- |
| `wt create [local\|origin] <ref> [name]`, `wt remove [name]` | Create or remove worktrees, by argument or in the terminal UI |
| `gh [pr]`                                                    | Open GitHub, or a pull request by number                      |
| `usage`                                                      | Show AI provider usage                                        |
| `upgrade`                                                    | Upgrade a package                                             |
| `status`                                                     | Show dev servers, setup files, env files and tool checks      |
| `ports [range]`, `kill [port\|all]`                          | List dev servers and their ports, or stop them                |
| `fresh`                                                      | Remove `node_modules` and build output, then reinstall        |
| `timeline`, `config`, `completions`                          | Command history, edit the config file, shell completions      |
| `licenses`                                                   | Print the licenses of the third-party code visor carries      |

`visor gh` works in the current checkout's repository, or one you pick from your own. New worktrees go in a `<repo>.worktrees` folder beside the current repository unless you set `worktree` in the config, which `visor config` opens.

```sh
visor wt create PROJ-123              # a local branch or ref
visor wt create PROJ-123 PROJ-123-fix # ref, then worktree name
visor wt create origin PROJ-123       # from origin
visor wt remove PROJ-123-fix
```

Without arguments, both open the terminal UI. The list to remove from shows each branch's newest pull request beside it, with a `Merge:` status like the pull request's own card. It says merged or closed once the pull request is finished, mergeable or conflicting while it's open, or that the branch has no pull request, so you can tell which worktrees are finished. Filter by the word, such as `/merged`. It needs `gh` signed in and a GitHub checkout. Without them the list shows no states.

Install zsh completions with:

```sh
visor completions > "$ZSH_CACHE_DIR/completions/_visor"
```

## AI usage

`visor usage` shows provider limits laid out like the app's Usage page: the limit to watch, the fullest of the limits the usage rings follow, then each provider's windows, most used first, with when each resets. `m` shows the windows hidden by default. Anthropic's rate limits apply across every client on the account, so the CLI caches its last good result for a minute. After a rate limit it backs off and shows the cached numbers.

It lists Anthropic and Claude Code, then every provider you're signed in to in Pi that the [pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage) extension reads, with balances and spend under their windows. Pi refreshes its own sign-ins, and the CLI refreshes Claude Code's credentials file when it's about to expire, so you don't have to open either app first. `ai_usage` in `config.json` switches off `anthropic` or `claude-code`. When Settings, Providers reads GitHub Copilot's usage from an organization, so does `visor usage`, with your GitHub CLI login. See [Copilot through an organization](/docs/connect/models/#copilot-through-an-organization).

## What it offers Visor

`visor capabilities` prints what this build of the CLI can do for Visor, as one line of JSON, and Visor asks it once for each build:

```json
{
  "version": 1,
  "cli": { "id": "default", "name": "Visor", "version": "0.3.0" },
  "capabilities": ["workspaces", "environment-check"]
}
```

Every `visor` offers `workspaces`, the worktrees and dev servers Visor prepares through `visor managed`, and `environment-check`, the env file check in `visor status`. Visor shows a feature only when its CLI offers it. For example, GitHub's Deploy tab appears only beside a `visor` that offers `deploy`, and lists the apps and environments that `visor` names. A CLI from before the probe, or one that speaks a newer version, offers nothing extra until it's rebuilt. `name` is optional. Settings, Projects shows it as the CLI's name, like Visor or Acme, and reads one from the id when a CLI gives none.

For each repository, `visor` also picks how it manages worktrees, and Settings, Projects shows that choice beside each project.

## Using your own visor

You can point Visor at a `visor` you built yourself, such as one with your own commands or a provider for your own repositories. Set `VISOR_CLI_PATH` to its absolute path where your login shell sets its environment, like `~/.zprofile`, then restart Visor:

```sh
export VISOR_CLI_PATH="$HOME/bin/visor"
```

- It has to be an absolute path to an executable file. Visor doesn't expand `~`, so write `$HOME` and let your shell expand it.
- A relative path, a missing file or a folder is an error. Visor doesn't fall back to its own copy, and never looks on your PATH.
- Every part of Visor that runs `visor` uses yours: worktrees and dev servers through `visor managed`, the provider beside each project, deploys and AI usage. Rebuilding it is enough. Visor asks again when the file changes.
- Chats' shells don't get `VISOR_CLI_PATH`, `VISOR_CLI_ENTRY` or `VISOR_CLI_OUT`. A Visor dev server an agent starts from its shell in a checkout of Visor uses that checkout's own `visor`, and a build it runs there never builds yours.
- A sandboxed chat can read the file `VISOR_CLI_PATH` names but not change it, since Visor runs it outside the sandbox.
- Agents working on tickets never deploy. Visor refuses `deploy` and `deploy-json` through your `visor` by its path or name, through a link to it, on your PATH, and when an agent runs a visor from its source with `bun`, `node` or `tsx`. A copy of it under another name isn't recognised, so don't put one where agents can run it. You deploy from the Deploy tab.

Visor asks your `visor` two things: `visor capabilities`, for what it offers, and `visor managed provider`, for which provider manages each repository. When it offers `deploy`, GitHub's Deploy tab appears and runs `visor deploy-json`. Anything else it offers appears the same way. Its own commands are yours to run in the terminal.

Settings, Projects shows which Visor CLI is in use, by its name and version: the bundled one, this checkout's, or yours with its path, and what it offers. It also says when `VISOR_CLI_PATH` can't be used, or when your `visor` speaks a capabilities version this Visor doesn't read or doesn't answer at all. In those cases none of its extras appear.

## Where it keeps its files

The CLI keeps its config and history in `~/.config/visor/default/`. It's separate from the app's profile in `~/.config/visor/`.

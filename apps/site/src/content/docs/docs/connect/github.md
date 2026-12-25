---
title: GitHub
description: Install and sign in to the GitHub CLI, check that Visor sees it, and choose whose pull requests show up.
---

Visor connects to GitHub through your local GitHub CLI (`gh`) sign-in and stores no token. Signing in adds the GitHub page, pull request reviews and merges, GitHub items in Needs you, and agents that open and babysit PRs. Without `gh`, Visor hides the GitHub page and everything else still works.

## Install and sign in

On macOS:

```sh
brew install gh
gh auth login --web
```

On Linux, install `gh` with [GitHub's steps for your distribution](https://github.com/cli/cli/blob/trunk/docs/install_linux.md), then run `gh auth login --web`.

Pick GitHub.com and HTTPS, then finish in the browser. The default scopes (`repo`, `read:org` and `gist`) cover reading PRs, checks and Actions logs, reviewing, commenting and merging. For GitHub Enterprise, sign in with `gh auth login --hostname`.

## Check it works

```sh
gh auth status --active
```

Once signed in, setup's Tools step marks **GitHub CLI** as **Ready** and **GitHub** appears in the rail (`⌘6`). With several tabs or panes open in the Mac app, `⌘6` goes to a tab instead. You can revisit setup via **Run setup again** in Settings, Account and choose **Check again**.

Visor runs `gh` using the backend's `PATH`. Running `gh auth refresh` or signing in again takes effect without restarting Visor.

![Settings, GitHub in the web app, where Repositories is set to All, Only mine or Only my organizations'](../../../../assets/screenshots/settings-github.webp)

## Choose whose pull requests show

Under Settings, GitHub, **Repositories** filters which PRs and runs appear on this instance (**All**, **Only mine** or **Only my organizations'**). It does not restrict what agents can do with `gh`, and linked instances keep separate settings.

## Repositories and projects

Any local Git repository can be a project. See [projects and worktrees](/docs/using/projects-and-worktrees/). A PR links to a conversation automatically at Publish, or manually from the PR page.

## What agents do with it

At Publish, an agent commits, pushes its branch and opens a PR with `gh pr create`. At Babysit, it checks CI and reviews and fixes failures. Merging happens from Visor's PR page, where you confirm the exact commit. See [GitHub, Jira and usage](/docs/using/github-and-jira/).

## When it fails

| Problem                    | What to do                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| PR or repository not found | Check the repo name and PR number. For private repos, verify `gh auth status` uses the right account. |
| Not signed in or refused   | Run `gh auth status`, then `gh auth login --web` if logged out.                                       |
| Rate limited               | Wait a few minutes. Other tools sharing the account draw from the same quota.                         |
| Couldn't reach GitHub      | Verify the backend machine can reach `github.com`.                                                    |
| `gh` not installed         | Install `gh` on the backend machine and sign in.                                                      |
| GitHub read/write failed   | Check the GitHub error reason, usually missing permissions or PR state.                               |

If the GitHub page stays hidden, `gh` is not on the backend's `PATH`. Install it, then run **Check again** in setup's Tools step or restart the backend.

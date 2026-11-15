---
title: GitHub
description: Install and sign in to the GitHub CLI, check that Visor sees it, and choose whose pull requests show up.
---

Visor reaches GitHub through your own GitHub CLI, `gh`, and its sign-in. It stores no GitHub token. With `gh` signed in you get the GitHub page, pull request reviews and merges, the GitHub rows in Needs you, and agents that open and babysit pull requests. Without it, Visor leaves the GitHub page out of the rail, the command palette and the menus, and everything else works.

## Install and sign in

On macOS:

```sh
brew install gh
gh auth login --web
```

On Linux, install `gh` from [cli.github.com/packages](https://cli.github.com/packages), then run `gh auth login --web`.

Choose GitHub.com, HTTPS, and sign in in the browser. The scopes `gh auth login` asks for by default (`repo`, `read:org` and `gist`) cover everything Visor does: reading pull requests, checks and Actions logs, reviewing, commenting and merging. For GitHub Enterprise, sign in to that host with `gh auth login --hostname`.

## Check it works

```sh
gh auth status --active
```

It should say you're logged in to github.com. In Visor, setup's Tools step shows **GitHub CLI** as **Ready**. After setup, **Run setup again** in Settings, Account brings you back to it. **Check again** reads it afresh. **GitHub** then appears in the rail (⌘6).

Visor runs `gh` from the backend's environment, the same PATH your shell has. If you sign in again or refresh a token with `gh auth refresh`, Visor picks it up without a restart.

![Settings, GitHub, where Repositories is set to All, Only mine or Only my organizations'](../../../../assets/screenshots/settings-github.webp)

## Choose whose pull requests show

Settings, GitHub, **Repositories** decides whose pull requests and runs appear on this instance: **All**, **Only mine** or **Only my organizations'**. It doesn't change what agents can do with `gh`. Linked instances don't share it, so a work machine and a personal one can show different things.

## Repositories and projects

Visor works in repositories on disk, not on GitHub. Any Git repository on your computer can become a project. See [projects and worktrees](/docs/using/projects-and-worktrees/). A pull request links to a conversation when an agent opens it at Publish, or when you link one from the pull request's page.

## What agents do with it

At Publish, an agent commits, pushes its branch and opens the pull request with `gh pr create`. At Babysit it reads checks and reviews and fixes what fails. Agents never merge a pull request or push the default branch. You merge from the pull request's page in Visor, which asks you to confirm and merges only the commit you saw. See [GitHub, Jira and usage](/docs/using/github-and-jira/).

## When it fails

| Message                                                                                                             | What to do                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| GitHub couldn't find that pull request or repository. A private one the signed-in account can't see looks the same. | Check the number and the repository's name. For a private repository, check `gh auth status` names an account that can see it. |
| gh isn't signed in to GitHub, or its token was refused. Check `gh auth status`.                                     | Run `gh auth status`. Sign in again with `gh auth login --web` if it says you're logged out.                                   |
| GitHub is rate limiting this account. Try again in a few minutes.                                                   | Wait a few minutes. Another tool signed in as the same account can use up its limit.                                           |
| Couldn't reach GitHub. Check the network connection.                                                                | Check the backend's machine can reach github.com.                                                                              |
| The GitHub CLI, gh, isn't installed. Install it and run `gh auth login`.                                            | Install `gh` where the backend runs, then sign in.                                                                             |
| GitHub read failed: _reason_, or GitHub said no: _reason_                                                           | The reason is GitHub's own. A refused review, comment or merge usually means your access or the pull request's state.          |

If the GitHub page is missing, `gh` isn't on the backend's PATH. Install it, then **Check again** in setup's Tools step or restart the backend.

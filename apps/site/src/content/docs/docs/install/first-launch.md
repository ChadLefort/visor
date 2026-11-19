---
title: First launch and setup
description: The ten setup steps, what each one asks and saves, and how to run setup again.
---

A new profile opens on the setup page instead of the workspace. It has ten steps, listed down the side under **Setup steps**. **Continue** saves each step before moving on, **Back** returns to the one before, and you can click any step you've already reached. Everything you choose here lives in Settings afterwards.

![Visor's setup on step 1, Welcome to Visor, with the ten stages, Add a photo, the Name field and the optional Sign in from your phone section](../../../../assets/screenshots/setup-welcome.webp)

## 1. You

**Welcome to Visor.** Your name and photo show beside your messages.

- **Add a photo** takes a PNG, JPEG or WebP and crops it to a square.
- **Name** is required.
- **Sign in from your phone** is optional. This computer signs in on its own. A password lets your phone or another computer in too. Enter a **Password** of 12 to 128 characters, **Confirm password**, and choose **Set password**. You can set one later in Settings, Account.

## 2. Appearance

**Make it yours.** Pick a theme. It applies at once. One Dark is the default, and there are light and dark alternatives plus custom themes in Settings, Appearance. In the Mac app, **Opacity** and **Blur** let the desktop show through the window.

## 3. Models

**Connect a model.** Visor needs at least one model provider to work. Each provider has a card with **Sign in**. A signed-in card says **Signed in** and offers **Reconnect**. You don't need Pi installed, and if you already use it, the providers you signed in to there are already **Signed in** here. Once a model is available, **New tasks start on** picks the **Default model** and its **Thinking** level.

If Claude Code is installed and signed in, its card already says **Signed in**, with nothing to install. Two options sit under the cards: **Use your Claude subscription**, which shows how to sign in to Claude Code when you haven't, and **Use an API key** for providers that take one. [Model providers](/docs/connect/models/) walks through each, and how Claude Code and Anthropic differ.

**Anthropic bills at API prices, not against your Claude plan.** Claude Code runs on your plan. The Anthropic card in setup says the same.

If you continue without choosing, the first signed-in provider's default model becomes the default.

![Setup step 3, Connect a model, with Sign in cards for Anthropic, OpenAI and GitHub Copilot, and the Use your Claude subscription and Use an API key options](../../../../assets/screenshots/setup-models.webp)

## 4. Tools

**Check your tools.** Visor works through your own command-line tools and their sign-ins, and keeps no GitHub or Jira credentials of its own. The summary says how many of the tools Visor needs are ready, with **Check again**.

| Tool       | Used for                                   | Needed                                                |
| ---------- | ------------------------------------------ | ----------------------------------------------------- |
| Git        | Branches and worktrees                     | Yes                                                   |
| GitHub CLI | Pull requests, checks and reviews          | Optional. Without it Visor leaves out its GitHub page |
| Jira CLI   | Reading tickets and moving them at Publish | Optional. Chats, projects and todos work without it   |
| visor      | Worktrees, dependencies and dev servers    | Yes. The app carries its own                          |

Each row says **Ready**, **From the app**, **Signed out** or **Not installed**. A row that isn't ready shows the command that fixes it, like `brew install gh` and `gh auth login --web`, with a copy button. Run it in a terminal, then **Check again**. See [GitHub](/docs/connect/github/) and [Jira](/docs/connect/jira/).

**Use in Terminal too**, beside `visor`, links the app's copy into `~/.local/bin` so you can run `visor` in your own terminal. It never replaces an existing `~/.local/bin/visor`. If your shell doesn't search `~/.local/bin` yet, setup shows the line to add to `~/.zshrc` or `~/.bash_profile`. See [the visor CLI](/docs/settings/cli/).

In the Mac app, this step also shows **macOS permissions**: notifications, Local Network, App Management, Full Disk Access and Accessibility. Each row opens the System Settings pane where you allow it, and macOS asks for the microphone the first time you record a voice message. See [macOS permissions](/docs/settings/desktop/#macos-permissions).

macOS ties these to the app's signature. Downloads keep them through updates, because every release is signed with the same Developer ID. A build from source asks for them again after each build, until you set up a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds). See [how the Mac app is signed](/docs/install/macos/#how-the-mac-app-is-signed).

![Setup step 4, Check your tools: Git and visor are Ready, GitHub CLI is Signed out with gh auth login --web, and Jira CLI is Not installed with its brew command](../../../../assets/screenshots/setup-tools.webp)

## 5. Projects

**Where you work.** Add the repositories coding tasks work in as projects.

- **Add a project** adds one from anywhere on this computer, picked in the Mac app's folder dialog or typed elsewhere, or every repository in a folder like `~/development` at once. You can skip this and add projects later. See [projects and worktrees](/docs/using/projects-and-worktrees/#add-a-project).
- Each task gets its own worktree in a folder beside its project, like `~/development/site.worktrees` for `~/development/site`, unless the project names a folder of its own. Your checkouts stay as they are.

![Setup step 5, Where you work, with the projects list](../../../../assets/screenshots/setup-work.webp)

## 6. Jira

**Connect Jira.** This step is optional: **Skip Jira** moves on, and everything here is in Settings, Jira later. It has five parts, shown at the top: Connect, Board, Mapping, Projects and Ready.

1. **Connect** shows whether Visor can reach Jira, with your site and account. Visor works through the jira CLI's login and the `JIRA_API_TOKEN` in your environment, so set those up first. See [Jira](/docs/connect/jira/). **Check again** looks once more. Without a connection, **Continue** moves past Jira.
2. **Board** lists your Jira boards with their project and type. Pick the one Visor should follow. It becomes the default board, and you can switch any time from the Jira page.
3. **Mapping** puts the board's statuses in Visor's stage lanes where it guesses they go. It goes by the status names first, then by Jira's own status categories, and never puts a status in a stage before one to its left. A guess from the category alone says **not sure**. Drag any that are wrong, or use their **…** menu.
4. **Projects** lists the project keys Visor links, each with the projects its tickets work in. A ticket starts in its key's first project, and with more than one, its agent picks the one the work belongs in. A key with no project says so, and its tickets don't start until you link one, but it doesn't hold up **Continue**. See [Jira](/docs/connect/jira/#intake).
5. **Ready** sums up what Visor does with the board: which statuses Jira intake starts tickets from, where Needs you asks you to move approved work, and which project keys link tickets in branches and pull request titles. When the board has a Building status, **Start assigned Jira tickets automatically** is here too. It's off by default. Turned on, new tickets assigned to you in those statuses start on their own, except sub-tasks and epics, and agents start work on them without asking.

![Setup step 6, Connect Jira, on its Mapping part: TEST Sprint board's statuses in the stage lanes Visor guessed for them](../../../../assets/screenshots/setup-jira.webp)

## 7. GitHub

**Connect GitHub.** This step is optional: **Skip GitHub** moves on. Visor shows pull requests, checks and runs through your `gh` sign-in. If the GitHub CLI isn't signed in, the step says so. Run `gh auth login`, then **Check again**, or **Continue** to skip GitHub for now. See [GitHub](/docs/connect/github/).

Once `gh` is signed in, **Whose repositories show** picks **All**, **Only mine** or **Only my organizations'**. Change it any time in Settings, GitHub.

## 8. Skills

**Install skills.** Visor's stages follow a few agent skills, such as writing a pull request description and watching it until it's green. `visor-cli` shows agents how to run the `visor` CLI safely. Setup checks each skill you don't have yet. Uncheck any you don't want. **Continue** copies the checked ones into your skills folder, `~/.agents/skills` by default. There you can edit them, and other agents can use them too. Setup remembers what you unchecked when you run it again. A skill you already have stays as it is. Setup never replaces or changes a skill, or a folder, of the same name in your skills folder.

The app carries six plain, generic skills: `pr-description`, `pr-babysit`, `merge-conflict` and `gh-stack`, which the default workflow's stages name, `visor-cli` for the `visor` CLI, and `agent-desktop` for [desktop automation](/docs/using/agent-tools/#desktop-automation). `gh-stack` and `agent-desktop` come from GitHub's `gh stack` extension and Vercel's `agent-desktop`, under their licences, which ship beside them.

Add your own skills beside them in the same folder. To layer your team's rules on a bundled skill without editing it, write an add-on skill, like `team-pr-description` with your reviewers and ticket rules. Then name both in the stage's instructions in [Settings, Workflow stages](/docs/settings/settings/#workflow-stages): "Read the `pr-description` skill, then `team-pr-description`, and follow both." Each bundled skill tells the agent to read an add-on the workflow names and apply its rules on top.

## 9. Tasks

**How tasks run.** In either mode, Visor never merges a pull request or pushes the default branch, and in Jira it only moves a ticket.

- **Default mode for new tasks** is **Manual**, which pauses after each stage, or **Auto**, which keeps going until Visor needs you.
- In the desktop app, **Start Visor when you log in** keeps the backend running for crons, Discord and your other devices before you open the app.

## 10. Ready

**You're all set.** A summary lists your profile, theme, model, tools, projects, Jira board, GitHub, skills, login behavior and mode, each with **Edit**. Below it, a note points to what else lives in Settings: workflow stages, which models the picker offers, calendars, linked instances, notifications and keyboard shortcuts. **Start using Visor** finishes setup. The desktop app restarts its backend once to pick up your sign-ins.

## Run setup again

Settings, Account, **Run setup again** walks through the steps with everything you set before still in place. It's disabled while Settings has unsaved changes. Save or discard them first. **Run setup again** in the command palette does the same.

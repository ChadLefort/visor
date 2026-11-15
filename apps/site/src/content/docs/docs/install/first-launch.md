---
title: First launch and setup
description: The eight setup steps, what each one asks and saves, and how to run setup again.
---

A new profile opens on the setup page instead of the workspace. It has eight steps, listed down the side under **Setup steps**. **Continue** saves each step before moving on, **Back** returns to the one before, and you can click any step you've already reached. Everything you choose here lives in Settings afterwards.

![Visor's setup on step 1, Welcome to Visor, with the eight stages, Add a photo, the Name field and the optional Sign in from your phone section](../../../../assets/screenshots/setup-welcome.webp)

## 1. You

**Welcome to Visor.** Your name and photo show beside your messages.

- **Add a photo** takes a PNG, JPEG or WebP and crops it to a square.
- **Name** is required.
- **Sign in from your phone** is optional. This computer signs in on its own. A password lets your phone or another computer in too. Enter a **Password** of 12 to 128 characters, **Confirm password**, and choose **Set password**. You can set one later in Settings, Account.

## 2. Appearance

**Make it yours.** Pick a theme. It applies at once. One Dark is the default, and there are light and dark alternatives plus custom themes in Settings, Appearance. In the Mac app, **Opacity** and **Blur** let the desktop show through the window.

## 3. Models

**Connect a model.** Visor needs at least one model provider to work. Each provider has a card with **Sign in**. A signed-in card says **Signed in** and offers **Reconnect**. You don't need Pi installed, and if you already use it, the providers you signed in to there are already **Signed in** here. Once a model is available, **New tasks start on** picks the **Default model** and its **Thinking** level.

Two options sit under the cards: **Use your Claude subscription**, which runs Claude through Claude Code's sign-in, and **Use an API key** for providers that take one. [Model providers](/docs/connect/models/) walks through each.

If you continue without choosing, the first signed-in provider's default model becomes the default.

![Setup step 3, Connect a model, with Sign in cards for Anthropic, OpenAI and GitHub Copilot, and the Use your Claude subscription and Use an API key options](../../../../assets/screenshots/setup-models.webp)

## 4. Tools

**Check your tools.** Visor works through your own command-line tools and their sign-ins, and keeps no GitHub or Jira credentials of its own. The summary says how many of the tools Visor needs are ready, with **Check again**.

| Tool       | Used for                                   | Needed                                                    |
| ---------- | ------------------------------------------ | --------------------------------------------------------- |
| Git        | Branches and worktrees                     | Yes                                                       |
| GitHub CLI | Pull requests, checks and reviews          | Optional. Without it Visor leaves out its GitHub page     |
| Jira CLI   | Reading tickets and moving them at Publish | Optional. Chats, projects and local tasks work without it |
| visor      | Worktrees, dependencies and dev servers    | Yes. The app carries its own                              |

Each row says **Ready**, **From the app**, **Signed out** or **Not installed**. A row that isn't ready shows the command that fixes it, like `brew install gh` and `gh auth login --web`, with a copy button. Run it in a terminal, then **Check again**. See [GitHub](/docs/connect/github/) and [Jira](/docs/connect/jira/).

**Use in Terminal too**, beside `visor`, links the app's copy into `~/.local/bin` so you can run `visor` in your own terminal. It never replaces an existing `~/.local/bin/visor`. If your shell doesn't search `~/.local/bin` yet, setup shows the line to add to `~/.zshrc` or `~/.bash_profile`. See [the visor CLI](/docs/settings/cli/).

In the Mac app, this step also shows **macOS permissions**: notifications, Local Network, App Management, Full Disk Access and Accessibility. Each row opens the System Settings pane where you allow it, and macOS asks for the microphone the first time you record a voice message. See [macOS permissions](/docs/settings/desktop/#macos-permissions).

macOS ties these to the app's signature. A downloaded update, or a new build from source, asks for them again. A build from source keeps them once you set up a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds). See [permissions after an update](/docs/install/macos/#permissions-after-an-update).

![Setup step 4, Check your tools: Git and visor are Ready, GitHub CLI is Signed out with gh auth login --web, and Jira CLI is Not installed with its brew command](../../../../assets/screenshots/setup-tools.webp)

## 5. Jira

**Connect Jira.** This step is optional: **Skip Jira** moves on, and everything here is in Settings, Jira later. It has four parts, shown at the top: Connect, Board, Mapping and Ready.

1. **Connect** shows whether Visor can reach Jira, with your site and account. Visor works through the jira CLI's login and the `JIRA_API_TOKEN` in your environment, so set those up first. See [Jira](/docs/connect/jira/). **Check again** looks once more. Without a connection, **Continue** moves past Jira.
2. **Board** lists your Jira boards with their project and type. Pick the one Visor should follow. It becomes the default board, and you can switch any time from the Jira page.
3. **Mapping** puts the board's statuses in Visor's stage lanes where it guesses they go. It goes by the status names first, then by Jira's own status categories, and never puts a status in a stage before one to its left. A guess from the category alone says **not sure**. Drag any that are wrong, or use their **…** menu.
4. **Ready** sums up what Visor does with the board: which statuses Jira intake starts tickets from, where Needs you asks you to move approved work, and which project keys link tickets in branches and pull request titles.

![Setup step 5, Connect Jira, on its Mapping part: TEST Sprint board's statuses in the stage lanes Visor guessed for them](../../../../assets/screenshots/setup-jira.webp)

## 6. Skills

**Install skills.** Visor's stages follow a few agent skills, such as writing a pull request description and watching it until it's green. `visor-cli` shows agents how to run the `visor` CLI safely. Setup checks each skill you don't have yet. Uncheck any you don't want. **Continue** copies the checked ones into your skills folder, `~/.agents/skills` by default. There you can edit them, and other agents can use them too. Setup remembers what you unchecked when you run it again. A skill you already have stays as it is. Setup never replaces or changes a skill, or a folder, of the same name in your skills folder.

The app carries six plain, generic skills: `pr-description`, `pr-babysit`, `merge-conflict` and `gh-stack`, which the default workflow's stages name, `visor-cli` for the `visor` CLI, and `agent-desktop` for [desktop automation](/docs/using/agent-tools/#desktop-automation). `gh-stack` and `agent-desktop` come from GitHub's `gh stack` extension and Vercel's `agent-desktop`, under their licences, which ship beside them.

Add your own skills beside them in the same folder. To layer your team's rules on a bundled skill without editing it, write an add-on skill, like `team-pr-description` with your reviewers and ticket rules. Then name both in the stage's instructions in [Settings, Workflow stages](/docs/settings/settings/#workflow-stages): "Read the `pr-description` skill, then `team-pr-description`, and follow both." Each bundled skill tells the agent to read an add-on the workflow names and apply its rules on top.

## 7. Work

**Where you work.** These settings decide which repositories coding tasks work in and where they make changes.

- **Projects** lists the repositories you've added. **Add a project** adds one from anywhere on this computer, picked in the Mac app's folder dialog or typed elsewhere, or every repository in a folder like `~/development` at once. You can skip this and add projects later. See [projects and worktrees](/docs/using/projects-and-worktrees/#add-a-project).
- **Worktree folder** is where each coding task gets its own worktree, unless its project names a folder of its own. Set it before running a ticket or Board task. Preparing a worktree without one fails with "Set a worktree folder in Settings before preparing."
- **Jira tickets start in** appears once a Jira token is set. See [Jira](/docs/connect/jira/).
- **Default mode for new tasks** is **Manual**, which pauses after each stage, or **Auto**, which keeps going until Visor needs you.
- In the desktop app, **Start Visor when you log in** keeps the backend running for crons, Discord and your other devices before you open the app.

![Setup step 7, Where you work, with the projects list, Jira tickets start in, the Worktree folder and Manual or Auto for new tasks](../../../../assets/screenshots/setup-work.webp)

## 8. Ready

**You're all set.** A summary lists your profile, theme, model, tools, Jira board, skills, projects, login behavior and mode, each with **Edit**. **Start using Visor** finishes setup. The desktop app restarts its backend once to pick up your sign-ins.

## Run setup again

Settings, Account, **Run setup again** walks through the steps with everything you set before still in place. It's disabled while Settings has unsaved changes. Save or discard them first.

---
title: First launch and setup
description: What each setup step asks and saves, and how to run setup again.
---

A new profile opens on the setup flow. The Mac app has nine steps. The web version, which the Linux and Windows apps also show, has eight, because it has no **Permissions** step. The screenshots here show the web version. **Continue** saves each step before advancing, and every choice remains editable in Settings afterward.

On Windows, the app first [gets WSL and a distro ready](/docs/install/windows/#the-first-time-you-open-it), then opens this setup.

![Visor's setup on step 1, Welcome to Visor, with the eight stages, Add a photo, the Name field and the optional Sign in from your phone section](../../../../assets/screenshots/setup-welcome.webp)

## 1. You

Set your display name (required) and optional profile photo (PNG, JPEG or WebP, cropped square).

Under **Sign in from your phone** (optional), you can set a 12 to 128 character password. Browsers and phones sign in with it and the username shown there, including a browser on this computer. The app signs in on its own with this computer's device key. On the web and in the Windows and Linux apps, **Continue** also sets a password you've typed. You can set or change the password later in Settings, Account (Settings, Authentication in the Mac app).

## 2. Appearance

Pick a theme. **Auto**, the default on the web, follows your system: One Dark when it's dark, GitHub Light when it's light. The Mac app starts on **Match Visor**, which uses the theme Visor has on every device. Any other choice there is for this Mac only. Custom themes live in Settings, Appearance.

In the Mac app, scroll down for **Window opacity**, how much of the desktop shows through the window, and **Glass**, how much shows through the sidebar, popups and controls. The window starts out solid. Both settings are for this Mac only and stay in Settings, Appearance.

## 3. Models

Connect at least one model provider. The Mac app lists them all under **Add a provider**. Claude Code, Codex, GitHub Copilot and Antigravity come first, and on the web and in the terminal the rest are behind **More providers**. Already signed-in providers (including existing Pi logins, without needing Pi installed) appear under **Connected**; others offer **Sign in** or **Add key**.

Once connected, pick your **Default model** and **Thinking** level (otherwise Visor defaults to the first connected provider). Claude Code signs in by itself, outside Visor. Its **Sign in** button shows the commands that install it and sign in, and a **Check again** button. Once Claude Code is signed in it appears under **Connected**. With no provider connected, the step's button reads **Continue without a model**. **Anthropic bills at API rates, not against your Claude subscription**, while Claude Code uses your plan. See [model providers](/docs/connect/models/).

![Setup step 3, Connect a model, with Sign in buttons for Claude Code, Codex, GitHub Copilot and Antigravity, and More providers](../../../../assets/screenshots/setup-models.webp)

## 4. Tools

Visor runs your local CLIs with their own logins and stores no GitHub or Jira credentials.

| Tool           | Used for                                   | Needed                                              |
| -------------- | ------------------------------------------ | --------------------------------------------------- |
| Git            | Branches and worktrees                     | Yes                                                 |
| GitHub CLI     | Pull requests, checks and reviews          | Optional. Without it Visor hides the GitHub page    |
| Jira CLI       | Reading tickets and moving them at Publish | Optional. Chats, projects and todos work without it |
| visor          | Worktrees, dependencies and dev servers    | Yes. Bundled with the app                           |
| GitHub Copilot | Inline code suggestions in the Code view   | Optional. Downloaded on demand for the desktop app  |

Each tool reports **Ready**, **From the app**, **Signed out** or **Not installed**, with a command to copy (such as `brew install gh` or `gh auth login --web`) and **Check again**. On Linux the command uses Homebrew, `apt`, `dnf` or `pacman`, whichever you have. A tool none of them has comes with its download page instead, and so does `gh` with `apt`, whose version is too old for Visor. See [GitHub](/docs/connect/github/) and [Jira](/docs/connect/jira/). With `gh` signed in, Visor shows all visible repositories by default; narrow this in Settings, GitHub.

Choose **Use in Terminal and add its skill** beside `visor` to symlink `~/.local/bin/visor` to the bundled binary (without overwriting an existing file) and copy the `visor-cli` skill into your skills folder, so agents know how to use it. If you have a skill of that name that you wrote or changed, Visor leaves it alone. The button isn't there when your shell already finds a `visor`, such as one from Homebrew. If `~/.local/bin` isn't on your PATH, setup prints the line to add to `~/.zshrc` or `~/.bash_profile`. See [the visor CLI](/docs/settings/cli/).

![Setup step 4, Check your tools: Git and visor are Ready, GitHub CLI is Signed out with gh auth login --web, and Jira CLI is Not installed with its brew command](../../../../assets/screenshots/setup-tools.webp)

## 5. Projects

Add the Git repositories you work in using **Add a project** (single directories or bulk-importing every repo inside a directory like `~/development`). You can skip this and add projects later ([projects and worktrees](/docs/using/projects-and-worktrees/#add-a-project)).

Each task creates its own worktree in a sibling directory (such as `~/development/site.worktrees` for `~/development/site`) unless overridden on the project, leaving your main checkout untouched.

![Setup step 5, Where you work, with the projects list](../../../../assets/screenshots/setup-work.webp)

## 6. Jira

Optional (**Skip Jira** advances past it, and all options live in Settings, Jira). The web splits this step into five parts. The Mac app shows only **Connect** until Jira answers, then the first four on one page with the automatic start switch below them, and the terminal lists them as rows:

1. **Connect.** Verifies `jira` CLI auth and `JIRA_API_TOKEN` in your environment ([Jira](/docs/connect/jira/)).
2. **Board.** Picks the default Jira board (switchable anytime from the Jira page).
3. **Mapping.** Places board statuses into Visor's stage lanes by status name, then Jira category. The web marks category-only guesses **not sure**. Drag statuses or use their **...** menu to adjust.
4. **Projects.** Maps Jira project keys to local repositories. Multi-project keys start in the first project and let the agent pick the right one; unlinked keys wait to start until linked ([Jira](/docs/connect/jira/#intake)).
5. **Ready.** On the web, summarizes intake statuses, approval move targets and linked keys. If your board has a Building status, you can enable **Start assigned Jira tickets automatically** (off by default; auto-starts newly assigned tickets in those statuses, skipping sub-tasks and epics).

![Setup step 6, Connect Jira, on its Mapping part: TEST Sprint board's statuses in the stage lanes Visor guessed for them](../../../../assets/screenshots/setup-jira.webp)

## 7. Skills

Setup offers the three skills the default workflow uses when it opens a pull request and gets it to pass. **Install 3 and continue** copies the checked ones into `~/.agents/skills` without overwriting existing skills or directories, and Visor remembers the ones you uncheck. **Skip skills** installs none. A skill you've symlinked there yourself counts as installed, even if its target isn't on this computer:

- `pr-description` writes the pull request's description.
- `pr-babysit` fixes failing checks, conflicts and review comments.
- `merge-conflict` resolves a rebase that stops on conflicts.

The `visor-cli` skill comes with [the `visor` command](/docs/settings/cli/#put-it-on-your-path). You can install any bundled skill later from the Skills list in Settings.

To layer team rules onto a bundled skill without editing it, add a companion skill (like `team-pr-description`) in the same directory. Then reference both in [Settings, Workflow stages](/docs/settings/settings/#workflow-stages), for example: "Read the `pr-description` skill, then `team-pr-description`, and follow both."

## 8. Permissions (Mac app)

All of these are optional: Visor works without them, and you can turn them on later. Each tile says what a permission is for and whether it's on: Notifications, App Management, Local Network, Full Disk Access, Accessibility, Screen Recording and Microphone. **Allow…** makes macOS ask, and **Open System Settings** opens that permission's page with a guide beside it. Settings, Permissions shows the same list later ([macOS permissions](/docs/settings/desktop/#macos-permissions)).

## 9. Ready

Review your setup summary and jump back to edit any section. New tasks default to **Manual** mode (pausing after each stage), with per-task switches to **Auto**; change defaults in Settings, Workflow and starting at login in Settings, General on a Mac or Settings, Background on Linux.

Clicking **Start using Visor** reloads your shell environment and model logins first so tokens or tools added during setup work immediately without a restart.

## Run setup again

Open Settings, Account and choose **Run setup again** to revisit setup with existing values intact. On the web, save or discard any unsaved Settings changes first. The web also has it in the command palette. In the terminal, **Run setup again** is on the Tools page.

## In the terminal

Run `visor` on a new profile and it opens the same steps in your terminal, except **Permissions**, such as on a Linux server or over SSH. If Visor has never run on this computer, `visor` starts it first. Whichever you finish, the app and the terminal don't ask again.

- **Moving.** `Enter` goes on and `Esc` goes back. The number of a step you've reached, or a click on it, opens it. You can click everything.
- **Quitting.** Each step saves what you chose. If you quit halfway, setup opens at the first step again with your choices in place.
- **Font.** Visor's icons need a [Nerd Font](/docs/install/terminal/#icons). In Apple's Terminal, step 1 offers **Use JetBrains Mono** if the font you have lacks them.
- **Password.** On Linux or over SSH, set one in step 1. Your browser and phone sign in with it and the username shown there.
- **Signing in to a model.** Setup shows the address, and the code if there is one, with a key to copy each. Open the address in a browser on any device. Some providers send the browser back to the computer Visor runs on. When that can't work, paste the address you end up at.
- **Only in the app.** Your photo, the GitHub Copilot download, moving Jira statuses between stages, **Use in Terminal and add its skill**, and **Permissions** in the Mac app.

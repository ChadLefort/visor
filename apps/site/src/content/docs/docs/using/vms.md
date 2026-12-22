---
title: VMs
description: Run projects, crons and worktrees in devvm Linux VMs, and set devvm up for Visor.
---

Visor can run an agent's commands in a Linux VM instead of on your computer. It doesn't run VMs itself. It uses [devvm](https://devvm.dev), a command line tool that runs each VM for one folder and mounts that folder at the same path inside it. A file at `/Users/you/development/app/src/main.ts` is at the same path in the VM, so paths in logs, errors and agent output mean the same thing on both sides.

Three things can use a VM:

- **A project.** Its chats, tickets and todos then run their commands in the VM you assign it. See [run a project in a VM](#run-a-project-in-a-vm).
- **A cron** that reads untrusted text, such as mail, web pages or issue comments. Its commands and file tools stay in the VM's folder, and it holds only the logins you give devvm. See [sandboxing](/docs/using/agent-tools/#sandbox) for exactly what it can and can't do.
- **A ticket or chat's worktree**, as a third runtime beside Host and Dev container. Packages install in the VM and dev servers run there, while Git, `gh` and `jira` stay on your computer.

## Set up devvm

devvm runs on Macs with Apple silicon and on Linux. Install it with Homebrew:

```sh
brew install devvmhq/tap/devvm
```

Or use devvm's install script, which also offers to install Lima if you don't have it:

```sh
curl -fsSL https://github.com/devvmhq/devvm/releases/latest/download/install.sh | bash
```

[devvm's install page](https://devvm.dev/docs/getting-started/install/) lists what it needs. Visor looks for `devvm` on your `PATH` and in Homebrew's folders. Until it finds it, the cron editor asks you to install devvm, and the VM options appear once you have. If you use [your own `visor`](/docs/settings/cli/#using-your-own-visor), rebuild it when the cron editor says to update it.

The first VM is slow, because devvm builds its base image first. That took about 20 minutes on an Apple silicon Mac. VMs made after that are ready in under a minute.

devvm's own settings apply to every VM Visor makes:

- `devvm setup` picks the size, coding agents and layers new VMs get. A [layer](https://devvm.dev/docs/using/customizing/#your-own-layers) is your own script that runs on top of the base image, such as one that installs your shell and editor setup.
- `devvm agent import claude` copies Claude Code's settings, skills and plugins from your computer, and `devvm agent login claude` logs it in once. Every VM with Claude Code gets both, a cron's VM included, so its commands can use that login. See devvm's [coding agents](https://devvm.dev/docs/using/coding-agents/) page for the others.
- Add the toolchains your repositories need with `devvm tools add node python` in the VM's folder. devvm's list of [shared tools](https://devvm.dev/docs/using/toolchains/) doesn't include every package manager, so install anything else, such as Bun, in a layer or inside the VM.
- `devvm network` in a VM's folder shows or changes its [network tier](https://devvm.dev/docs/safety/network/). **Make VM** in the cron editor, **Make a VM for this project** and a worktree's own VM use the allowlist tier, which reaches only devvm's built-in hosts and the ones you add. Run `devvm network internet` in a VM's folder if its installs or jobs need hosts the allowlist doesn't have.

## Make a VM

There are four ways to get a VM Visor can use:

- In **Edit project**, choose **Make a VM for this project**. The VM's folder is the project's own directory.
- In the cron editor, type a name under **Run in a VM** and choose **Make VM**. In the Mac app, use **New VM** on the Servers page, where you also pick its network tier, or in a worktree's VM picker. Visor makes these in its profile's `vms` folder.
- Run `devvm` in any folder. Visor lists every devvm VM, not only the ones it made.
- Pick **VM** as a worktree's runtime and leave **Its own VM** selected. Visor makes a VM for that worktree and deletes it with the worktree.

### How to set up one VM for all your work

If your repositories live under one folder, one VM for that folder can hold all of them and every worktree you make. For example, with your code in `~/development`:

1. Make the VM from that folder:

   ```sh
   cd ~/development
   devvm --here --network internet --cpus 4 --memory 6 --no-git-protect
   ```

2. Add the toolchains your repositories need: `devvm tools add node`.
3. In Visor, pick the `development` VM under **Runs in** in each project's **Edit project**, and under **Run in a VM** for crons.

A worktree can only use a VM whose folder holds it, so keep Visor's worktree folder inside that folder too. See [projects and worktrees](/docs/using/projects-and-worktrees/).

`--no-git-protect` keeps Git on your Mac working as usual in those repositories. It also lets an agent in the VM change a Git hook that later runs on your computer, so leave it out if you don't trust what runs there. See [Git on your Mac](#git-on-your-mac).

## Run a project in a VM

1. Open **Edit project** from the project's menu.
2. Under **Runs in**, pick a VM, or choose **Make a VM for this project**. The list shows only VMs whose folder holds the project.
3. Save.

New chats, tickets and todos in the project then run their shell commands in that VM, and Visor starts it if it's stopped. Conversations you already have stay where they were. Git, `gh`, `jira` and `visor managed` still run on your computer, which has your sign-ins, and so do the agent's own tools for reading and editing files.

To run one chat somewhere else, use the chip beside **Where** in the new chat's composer. It shows up once a VM holds the project.

A worktree uses the project's VM when that VM's folder holds it too, as in the [shared setup](#how-to-set-up-one-vm-for-all-your-work). A VM made for the project alone can't see the worktrees beside it, so each of those gets its own VM.

Packages are the one thing to watch when a chat works directly in the project's directory. The VM and your Mac share that directory, but native packages installed on macOS don't run in Linux, and reinstalling them in the VM breaks them for your Mac. Start the chat in a new worktree to give it its own packages.

## Run a cron in a VM

1. Open the cron in **Bot**, **Crons**.
2. Under **Run in a VM**, pick a VM, or make one.
3. Save.

Several crons can share a VM. The VM keeps running after a run ends, since devvm doesn't stop idle VMs. Stop it with `devvm stop` in its folder, or from the Mac app's Servers page.

Each run's chat starts in the VM's folder, unless the cron's project is inside it, in which case the chat starts in the project. A cron that was sandboxed before VMs existed refuses commands until you pick a VM for it. Saving other changes to it leaves it sandboxed.

## Run a ticket's worktree in a VM

A ticket starts on **Project default**, which runs it where its project runs. To give one ticket a VM of its own, pick **VM** beside its **Start** button. If the ticket moves to another project before its worktree exists, it runs where that project does.

For a chat, pick **VM** in its details before its worktree exists. You can also choose which VM there:

- **Its own VM.** Visor makes a VM just for this worktree and deletes it when you remove the worktree. Each one costs a VM's memory while it runs.
- **An existing VM whose folder holds the worktree,** such as the `development` VM above. Removing the worktree leaves the VM for the others.

Preparing the worktree then:

1. Creates it without installing packages or running Git hooks on your computer.
2. Makes the VM when it needs one.
3. Installs packages inside the VM, with the repository's own package manager and lockfile. Native packages built for macOS wouldn't run in Linux, so they never install on your computer for a VM worktree.

Dev servers run in the VM. devvm forwards each one's port to the same port on your computer, so `.localhost` names and `localhost:PORT` work as they do for host worktrees. Stopping a service stops it in the VM.

The agent's shell commands run in the VM. Git, `gh`, `jira` and `visor managed` run on your computer, which has your sign-ins. As with [dev containers](/docs/using/dev-containers/#how-commands-run), the agent keeps the two apart in separate shell calls.

The runtime locks once the worktree exists. **Open on phone** isn't available for VM worktrees yet.

## Get into a VM

From the VM's folder, `devvm` opens a shell in it and starts it first if it's stopped. Inside a repository that has its own Git folder, add `--parent`. Without it, devvm makes a new VM for that repository instead of using the one above it:

```sh
cd ~/development/app
devvm --parent
```

The Mac app opens VMs from the VM chip on a chat and from the Servers page:

- **Open SSH Terminal** opens a shell in a terminal pane.
- **Open Desktop** shows the VM's desktop in a pane. It needs devvm's desktop layer, which you add with `devvm layer add desktop` in the VM's folder, and it only works when the Mac app runs on the same computer as the Visor server. See [devvm's desktop docs](https://devvm.dev/docs/using/desktop/).

## Clone VMs

A VM made with `devvm --clone` works on its own clone of the repository instead of your folder. Visor lists clone VMs too. In the Mac app, **Fetch from VM** in the Git drawer brings the clone's branches back to your repository, and nothing reaches your repository until you fetch. See [devvm's clone docs](https://devvm.dev/docs/using/clone/).

## Git on your Mac

On a Mac, devvm's [Git protection](https://devvm.dev/docs/safety/git-protection/) is on by default. It locks the Git settings and hooks of the repositories in a VM's folder, so nothing in the VM can change what runs on your computer. The locks stay on while the VM is stopped. With them on, some Git commands don't fully work on your Mac:

- `git push -u` pushes, but doesn't save the upstream.
- `git config` and `git remote add` can't save to the repository.
- `git worktree remove` deletes the worktree's folder but not Git's record of it, so you can't delete its branch. `visor wt remove` checks for the lock first and leaves the worktree as it was.

A VM Visor makes for a project or a worktree doesn't lock your repository, and the [shared VM setup](#how-to-set-up-one-vm-for-all-your-work) leaves protection off. To take the locks off a VM you already have, stop it and run this in its folder:

```sh
devvm git-protect off
```

devvm remembers the choice when the VM restarts. With the locks off, an agent in the VM can change a Git hook that later runs on your Mac, so leave them on for a VM whose agents you don't trust.

## What a VM doesn't protect

- A VM sees its whole folder, read and write. A worktree VM for `~/development` can change every repository in it.
- Git hooks in the folder are files the VM can edit, and some run on your computer the next time you commit. devvm warns about hooks paths inside the folder; see its [Git protection](https://devvm.dev/docs/safety/git-protection/) page.
- A VM has only the logins you give devvm: a coding agent's login, or a [secret](https://devvm.dev/docs/cli/devvm_secret/) such as a GitHub token. Without a secret, `git push`, `gh`, `npm publish` and `ssh` from inside fail as if you never signed in.

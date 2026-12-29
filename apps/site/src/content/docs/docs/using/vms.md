---
title: VMs
description: Run chats, tickets and crons inside devvm Linux VMs, give a worktree its own VM, and set devvm up for Visor.
---

A chat, a ticket or a cron can run in a Linux VM instead of on your computer. The agent, its commands and the files it edits are all inside the VM, which has its own copy of the project. You start work, answer questions and review in Visor as you do now.

Visor doesn't run VMs itself. It uses [devvm](https://devvm.dev), an open source command line tool by [w3cj](https://github.com/w3cj) that makes one VM for each folder.

These can use a VM:

- **A chat.** See [run a chat in a VM](#run-a-chat-in-a-vm).
- **A ticket or a todo.** Each gets its own branch and folder in the project's VM, and its commits come back to your computer. See [run a ticket in a VM](#run-a-ticket-in-a-vm).
- **A cron.** Its runs are chats in a VM. That suits a cron that reads untrusted text, such as mail, web pages or issue comments. See [run a cron in a VM](#run-a-cron-in-a-vm).
- **A worktree you make with `visor wt`.** It can get [its own VM](/docs/settings/cli/) with its own copy.

A chat without a project always runs on your computer. Such a chat is mostly for your todos, calendar and home, which an agent in a VM can't reach.

## Set up devvm

devvm runs on Macs with Apple silicon and on Linux. Install it with Homebrew:

```sh
brew trust --formula devvmhq/tap/devvm
brew install devvmhq/tap/devvm
```

Or use devvm's install script, which also offers to install Lima if you don't have it:

```sh
curl -fsSL https://github.com/devvmhq/devvm/releases/latest/download/install.sh | bash
```

Visor needs devvm 0.2.2 or newer, and `devvm upgrade` updates an older one. [devvm's install page](https://devvm.dev/docs/getting-started/install/) lists what else it needs. Visor looks for `devvm` on your `PATH` and in Homebrew's folders. Until it finds it, new chats and Jira tickets don't offer a VM and a cron's **Run in a VM** stays disabled. If you use [your own `visor`](/docs/settings/cli/#using-your-own-visor), rebuild it when Visor says to update it.

The first VM takes a few minutes longer, because devvm downloads its base image, about 390 MB, and builds the tools that VMs share. If it can't download the image, or you chose layers of your own, it builds those first, which takes longer. VMs made after that are ready in half a minute to a minute and a half, plus the time your project's packages take to install.

devvm runs at most 17 VMs at once. Starting one more fails with a message that names the ones that run, so stop one first.

### Models in a VM

There's nothing to log in to. A chat in a VM uses the models you're [signed in to](/docs/connect/models/) in Visor on your computer, with the same default model and favorites. When you sign in to another provider, running VMs get its models too.

The VM asks your Visor for each answer, and your computer runs the model with your login. That means:

- **Visor has to be running on your computer.** If you quit it, work in a VM stops within a few minutes. It carries on when Visor is back, and an answer that was cut off halfway starts again.
- **Code in the VM can use your models while Visor is connected**, and that counts toward your plan or API bill. It can't read a login or an API key, because those never go to the VM.
- **The answers count in the VM chat's [usage](/docs/connect/models/#usage)** on your computer. What a VM uses outside a chat, such as for a commit message, is listed as **Other work in a VM**. An answer that's cut off halfway counts what the provider had reported by then, or an estimate if it had reported nothing.

[Antigravity](/docs/connect/models/#antigravity) isn't available in VMs yet. Gemini works there with a Google [API key](/docs/connect/models/#api-keys). Models that a Pi package adds aren't available there either, because a package can run tools of its own on your computer.

#### Councils and subagents on Antigravity

Councils and subagents that name an Antigravity model still work in a VM. Their files don't change, and on your computer they run on Antigravity as usual. In a VM, Visor uses:

1. **The same Gemini model through your Google API key**, if you have one and Google lists the model under the same name. Most do. Gemini 3.1 Pro doesn't.
2. **The chat's own model** for a subagent, for the only worker or the only reviewer in a council, and for the one that applies its changes.
3. **Nothing** for any other council worker or reviewer, which is left out while the rest run.

The council's card says what was swapped or left out before you start it, and its report says so too. Pick another model for that member on the card to use that instead. For a subagent, the agent is told which model ran so it can tell you.

### Settings every new VM gets

- `devvm setup` picks the size, coding agents and layers. A [layer](https://devvm.dev/docs/using/customizing/#your-own-layers) is your own script that runs on top of the base image, such as one that installs your shell and editor setup.
- `devvm agent import claude` copies Claude Code's settings, skills and plugins from your computer. See devvm's [coding agents](https://devvm.dev/docs/using/coding-agents/) page for the others.
- `devvm tools add node python`, run in a VM's folder, adds the toolchains your project needs. devvm's list of [shared tools](https://devvm.dev/docs/using/toolchains/) doesn't include every package manager, so install anything else in a layer or inside the VM.
- `devvm network` in a VM's folder shows or changes its [network tier](https://devvm.dev/docs/safety/network/). VMs that Visor makes use the allowlist tier, which reaches only devvm's built-in hosts and the ones you add. If an install or a job can't reach a host, see [when a host is blocked](#when-a-host-is-blocked).

### When a host is blocked

VMs reach GitHub, package registries and other common developer sites. Anything else is blocked until you allow it. A chat or ticket in a VM shows the hosts it couldn't reach, each with an **Allow** button. Allowing one applies to all work in that VM.

You can also run these in the VM's folder:

- `devvm network log --blocked` lists the hosts the VM couldn't reach, each with the command that allows it.
- `devvm network allow HOST` allows one.
- `devvm network learn` helps when there are many. The VM can reach the whole internet while you run your installs and jobs, and `devvm network lock` then keeps only the hosts you choose.

Avoid `devvm network internet`. It lets anything in the VM send what it reads to any public host, for as long as the VM has it.

## Run a chat in a VM

1. Start a new chat and pick a project.
2. Click **This computer** by the message box and pick **New VM**, or a VM the project already has. A new VM needs the project to be a Git repository.
3. Send your message.

In this clip the agent installs a bad npm package. The package finds no SSH key or npm token in the VM, and the VM's network blocks its upload. The agent's fix comes back with [**Bring commits back**](#get-the-work-back), and then the VM is deleted. The clip was filmed in Visor's demo, so `free-cake` and the site it calls are made up, and you don't see the wait for a real VM. It's also from when VMs still had a placeholder for Claude's login, which they don't need any more.

<video controls muted playsinline preload="none" width="1920" height="1200" poster="/clips/bad-package.webp" aria-label="An agent in a VM tries a bad npm package, removes it and commits its own fix">
  <source src="/clips/bad-package.mp4" type="video/mp4" />
</video>

A VM can't stop everything. See [what a VM doesn't protect](#what-a-vm-doesnt-protect).

The chat is in the sidebar right away, under its project and with a VM mark beside its name. While Visor makes the VM, the chat says what it's doing. You can leave the page or close Visor, because the chat starts by itself once the VM is ready. If something goes wrong, the chat keeps your message and says which step failed, why and what to check, with **Try again** and **Remove this chat**.

The button beside **This computer** sets where Visor edits. With **In the directory**, the VM belongs to the project, and later chats in the project can share it. With **New worktree**, **New VM** makes one for that worktree alone. That way a project can have as many VMs as it has worktrees. If a VM that works on your own files already holds the project, Visor offers that one and no **New VM**. A project outside a Git repository has no **New VM** either, because there's nothing for the VM to copy.

In a VM's chat you can:

- Read its changes, stage and commit them, and see its history on the **Changes** and **History** tabs.
- Open and edit its files on the **Code** page, with language servers running in the VM.
- Use a terminal in the VM. One you open from the chat starts in its directory there.
- Open the dev servers that Visor starts in it at their `.localhost` names.
- Open a server the agent starts itself, at `localhost` and its port. Each VM has 40 ports for this, which the agent knows about.

Files in a VM don't open in an editor or Finder on your computer, because they aren't there.

The agent knows it's in a VM. It follows your [own instructions](/docs/settings/settings/#instructions-and-subagents) and the project's, and it can use your subagents, [councils](/docs/using/councils/) and [skills](/docs/using/agent-tools/) as well as the project's. It also follows your workflows, the tools, skills and MCP servers you switched off, and your other settings for how agents work, and a change to those reaches a running VM at once.

Your skills go to the VM each time Visor connects to it, without `.env` files, files Git ignores, or links that lead out of your skills directory. If the VM has a skill of the same name, it keeps its own. Skills over 32 MB in total don't all go, and Visor's log names the ones that stay behind.

It reads and saves the same [memory](/docs/using/memory/#in-a-vm) as the project's chats on your computer. It can't use the tools that reach the rest of your Visor. Those are todos, the calendar, crons, scripts, chat search, your home, Google and your connected Chrome tab. It can't reach this computer, your [linked instances](/docs/settings/instances/#link-instances) or other VMs either, so `@` doesn't list them there, unless you [let VMs use your instances](#let-a-vms-chats-work-elsewhere).

### Run a project in a VM

Visor asks where a project runs, on this computer or in a VM, when you add it or start its first work. To change the answer, open **Edit project** from the project's menu, pick under **Runs in**, and save. New chats, tickets and todos then start there. Visor makes a new VM with the first of them. Work you already have stays where it is, and you can still pick another place for a single start.

### Start a chat in a VM from another chat

Type `@` in a chat on your computer and pick a VM, such as `@shop-vm` for the `shop` project's. Visor starts a chat there with your message, and its answer comes back to the chat you wrote in. You can also ask for it in words. [Linked instances](/docs/settings/instances/#link-instances) list each other's VMs too, as `shop VM on Studio`, and reach them through the computer that has them. The VM that crons without a project share isn't listed. See [mention instances](/docs/using/conversations/#instances) for follow-ups and models.

Parts of a split and single commands can go to a VM too. See [runs in VMs](/docs/using/orchestration/#runs-in-vms).

A message starts a stopped VM, but waiting for an answer doesn't. If the VM stops first, the chat you wrote in says so.

### Let a VM's chats work elsewhere

Turn on **Let VMs use your instances** in [Settings, Instances](/docs/settings/instances/#let-vms-use-your-instances) on the computer that has the VMs. In a VM's chat, `@` then lists this computer, your linked instances and your other VMs. You and the agent can start chats, runs and commands there, and the answers and branches come back to the VM's chat.

This lets the agent work outside the VM, on this computer too, so it's off until you turn it on.

### What the VM's copy has

With **In the directory**, the copy starts with your branches and the changes you haven't committed to tracked files. With **New worktree**, it starts on a new branch from the project's default branch, without your other branches or uncommitted changes.

Visor installs the project's packages inside the VM. After that, the two copies are separate, and nothing the agent does changes your checkout.

Untracked and ignored files stay on your computer, except the ones [you pick](#copy-ignored-files).

Worktrees the agent makes in the VM go in `.worktrees` inside the copy, and Git there ignores that folder.

A VM you made by running `devvm` in the project's folder is different. It works on your own files, and the picker says so. One you made with `devvm --clone` has its own copy, like Visor's. See [devvm's clone docs](https://devvm.dev/docs/using/clone/).

### Copy ignored files

Git ignores files such as `.env`, so they aren't in the VM's copy. Visor asks once per project which of them to copy. Names that look like production aren't ticked, and caches and installed packages aren't listed. To change the list, open **Edit project**. Code in the VM can read what you copy.

A change you make on your computer goes to the VM by itself while it runs. Visor never overwrites a file the agent changed. **Edit project** then says it changed in both places, and you can see both, keep yours or use the VM's. Nothing comes from the VM to your computer unless you choose it.

### Get the work back

A chat's commits stay in the VM until you bring them back. A [ticket's](#run-a-ticket-in-a-vm) come back by themselves. Choose **Bring commits back** on the chat's **Changes** tab. In the terminal chat, press `m` on the **Changes** or **History** tab and pick **Bring commits back from the VM**. Changes that aren't committed in the VM stay there.

- **A worktree with its own VM.** The commits go onto that worktree's branch on your computer. Visor refuses if files there aren't committed. If the branch has commits the VM doesn't, Visor leaves it alone and names the branch that holds the VM's commits, so you can merge them yourself.
- **A project's VM.** Visor lists the branches that have new commits, such as `devvm/main`, and doesn't touch your own. `git merge` with one of those names brings it into yours. If another VM took the name `devvm` first, the names start with `devvm-` and the folder instead.

Removing the last chat of a worktree with its own VM also brings its commits back, then deletes the VM and the worktree. It refuses while the VM, any worktree in it or the worktree on your computer has changes that aren't committed, or a worktree in the VM has commits on no branch, and it keeps a worktree that another chat on your computer uses.

Pushing from inside a VM needs a login you give devvm. See [what a VM doesn't protect](#what-a-vm-doesnt-protect).

### Stopping and deleting

A VM keeps running until you stop it with `devvm stop` in its folder, under **VMs** on the Servers page in the Mac and iPhone apps, or from the VM chip at the top of a chat in the Mac app. Its chats then say the VM is stopped. Choose **Start the VM** there, or send a message if the chat is still open. If you start the VM yourself with `devvm`, its chats come back by themselves. Archiving or snoozing one of its chats starts the VM too.

A project's VM stays when you remove its chats. To delete it, open **Edit project** from the project's menu and choose **Delete VM** under **Runs in**. The VM's chats keep their messages inside it, so they go too, and the project runs on your computer again. If other projects use the VM, Visor names them first. Visor refuses while a VM with its own copy, or a worktree in it, has uncommitted changes, or commits you haven't brought back. **Bring commits back** is there too. Branches you brought back but haven't merged stay in your checkout, with `saved/` in front, such as `saved/devvm/main`.

`devvm ls` and **VMs** on the Servers page in the Mac and iPhone apps list every VM, including ones Visor didn't make. Delete one there, from the Mac app's VM chip, or with `devvm rm` in its folder. [Chat cleanup](/docs/settings/settings/#chat-cleanup) leaves VM chats alone.

If you deleted or moved the folder of a VM with its own copy, its commits have nowhere to go, so Visor won't delete that VM. Put the folder back, or run `devvm rm --no-clone-check` with the VM's name from `devvm ls`. It asks first, then deletes the VM with all the work in it.

If you ran `claude` or another agent yourself in a VM, deleting the VM first saves that agent's history on your computer, in `~/.local/share/devvm/exports`. That starts a stopped VM, so it can take a few minutes, and if it fails, the VM stays. `devvm history` lists what's saved, and `devvm gc --history` deletes it. Visor saves nothing from a VM it made for one worktree.

In the same places as **Stop**, you can bring a VM up to date. What the button does depends on whose files the VM works on:

- **Update tools**, on a VM with its own copy, moves it to devvm's newest tools. Nothing in the VM is lost.
- **Rebuild**, on a VM that shares your files, does that too, and makes the VM again if its image has changed. The project's files and the VM's home folder stay, so its chats do too. Docker's images, containers and volumes are then lost, and so are programs installed outside the home folder, such as `apt` packages. Visor asks first. If the VM was made again, Visor sets up a worktree's databases again the next time it starts the worktree's dev servers. If it wasn't, they stay as they are.

### Visor's copy in the VM

Each VM runs its own Visor, which yours talks to over SSH. The app downloads it once per version from Visor's GitHub release and checks it against its `.sha256`. It's the Linux download [for the terminal](/docs/install/terminal/), about 200 MB: `Visor-Terminal-<version>-linux-arm64.tar.gz` for a Mac with Apple silicon and `Visor-Terminal-<version>-linux-x64.tar.gz` for Linux on x86-64. A Visor you run [from a checkout](/docs/install/from-source/) builds its own instead. If you built the desktop app yourself, `bun run desktop:install` builds the copy too, but only when devvm is already installed, so run it again if you add devvm later. A VM gets the new copy when you next use it after an update.

## Run a cron in a VM

1. Open the cron in **Bot**, **Crons**.
2. Turn on **Run in a VM**. A new cron in a project whose chats run in a VM starts with it on.
3. Save.

Each run is a chat in the VM, like one you start there yourself:

- **A cron with a project** runs in the VM that the project's chats use, or in one whose folder already holds the project. If there's neither, Visor makes a VM with its own copy of the code for the first run.
- **Crons without a project** share one VM. Its folder is `vms/crons` in Visor's profile directory, and no other files on your computer are in the VM. Their chats get the persona and the [memory](/docs/using/memory/#in-a-vm) that chats without a project have.

The schedule and the cron's script stay on your computer. The script runs there with its own logins, and only its output goes to the chat, so use one to collect what the VM can't reach.

A run starts a stopped VM, and the VM keeps running afterwards, since devvm doesn't stop idle VMs. If Visor can't make or start the VM, the run is marked **Failed** in the cron's history with the reason, and its chat stays listed with **Try again**.

A cron in a VM can use any of your models except Antigravity's and ones a Pi package adds. Without a model of its own it uses your default, or another model you're signed in to if VMs don't get your default. See [models in a VM](#models-in-a-vm).

Crons from before this switch have it on if they used a VM or the sandbox. If one had a model that VMs can't run, it now uses your default.

## Run a ticket in a VM

A ticket starts where its project runs, and so does a todo. To run a single one somewhere else, pick **This computer**, the project's VM or **New VM** beside its start button. **New VM** is for that ticket alone, which suits one you don't trust.

Each ticket gets its own branch and folder in the VM, from your computer's default branch. Many tickets can share one VM:

- **Set up once.** The VM's packages, allowed hosts, logins, Docker and test databases are shared by its tickets. Heavy test runs share its memory too.
- **Dev servers.** Each ticket's servers get their own ports and `.localhost` names.
- **Tickets can see each other's folders.** They can't see your computer or another project's VM.

The agent works through your workflow's stages in the VM. The project's Git hooks run there too, so a failed check goes straight back to the agent. You approve stages, answer questions and ask for changes in Visor as usual. A ticket keeps the workflow it started with, and it can't move to another project.

### Commits and pull requests

When a stage or the whole ticket is done, its commits come to your computer, onto a branch with the same name. If you have changed that branch yourself, Visor leaves yours alone and tells you where the VM's commits are.

A VM needs no GitHub login. When your workflow allows it, the agent asks Visor on your computer to push its branch and open or update its pull request, with the project's hooks skipped because they already ran in the VM. It can also read that pull request's checks, logs and reviews, and read and move its own Jira ticket. It can't comment, merge, push the default branch or reach another ticket's pull request. If you give devvm a [GitHub token](#what-a-vm-doesnt-protect), `gh` and `git push` work in the VM as well, without these checks.

Visor points out files that can run code on your computer, such as `package.json`. Look at them before you run the project there.

### Split and remove a ticket

Parts of a ticket in a VM run in the same VM, each in its own folder. A [council](/docs/using/councils/) that makes changes works there too.

Removing a ticket brings its commits back first, then removes its folder. It refuses while the folder has changes that aren't committed. The project's VM stays for the next one. A VM made for that ticket alone goes with it.

### Tickets from Visor 0.3.0

Visor 0.3.0 ran a ticket's agent on your computer and only its commands in a VM. Visor doesn't do that any more. A ticket or chat that started that way keeps its conversation and files, and does nothing until you choose:

- **Carry on on this computer**, in its details. The agent then also runs its commands on your computer. Packages in its folder were installed for Linux, so on a Mac it has to install them again. Dev servers that Visor starts for it still run in its old VM.
- **Remove it and start it again.** It then runs where its project runs.

### Worktrees that share a VM's folder

A worktree can also be in a folder that a VM shares with your computer: one that `visor wt` in Visor 0.3.0 made with a VM, or one inside [a VM you made on your own files](#one-vm-for-several-projects). They keep working.

Git on your computer doesn't run the project's hooks in such a worktree, or your own from `core.hooksPath`, because code in the VM could change what they do. That goes for commits and pushes by an agent, from the **Changes** tab and in your own terminal. Visor's own check that keeps agents from pushing the default branch still runs. Run the project's format, lint and check commands yourself before you commit. Git LFS uploads files from a hook too, so run `git lfs push origin <branch>` yourself, after you've checked that the worktree's `.lfsconfig` names no server you don't know.

If the VM works on a folder that holds the repository itself and devvm's Git protection is off, code in the VM can switch the hooks back on. With protection on, Visor may ask you to turn it off for a moment to prepare the worktree. Turn it on again after.

The hooks run again once Visor deletes the VM and the worktree stays. They come back as the VM left them, so look at the hook files, such as those in `.husky`, before you commit. If you deleted it with `devvm rm`, run `visor vm remove '{"folder":"/path/to/worktree"}'` to get them back.

### One VM for several projects

A VM whose folder holds several repositories can serve all of them and every worktree inside it. For example, with your code in `~/development`:

1. Make the VM from that folder:

   ```sh
   cd ~/development
   devvm --here --cpus 4 --memory 6 --no-git-protect
   ```

2. Add the toolchains your repositories need, such as `devvm tools add node`. If they need hosts that devvm blocks, [allow those](#when-a-host-is-blocked).
3. In Visor, pick the `development` VM under **Runs in** in each project's **Edit project**. Tickets, chats and crons in those projects then run in it.

This VM works on your own files, not a copy. Work in it changes your checkouts directly, so there's nothing to bring back, and packages it installs there are built for Linux, so they stop working on a Mac. Use worktrees to keep the two apart, and keep Visor's worktree folder inside the VM's folder too. See [projects and worktrees](/docs/using/projects-and-worktrees/).

`--no-git-protect` keeps Git on your Mac working as usual in those repositories. See [Git on your Mac](#git-on-your-mac) for what it gives up.

## Get into a VM

From the VM's folder, `devvm` opens a shell in it and starts it first if it's stopped. Inside a repository that has its own Git folder, add `--parent` to use a VM above it. Without it, devvm makes a new VM for that repository:

```sh
cd ~/development/app
devvm --parent
```

The Mac app opens VMs from the VM chip at the top of a chat, or when you right-click one under **VMs** on the Servers page:

- **Open SSH terminal** opens a shell in a terminal pane while the VM is running.
- **Open desktop** shows the VM's desktop in a pane. It's there only if the VM has devvm's desktop layer, and it only works when the Mac app runs on the same computer as the Visor server. The clipboard isn't shared either way. See [devvm's desktop docs](https://devvm.dev/docs/using/desktop/).

To add the desktop layer to a VM that shares your files, run `devvm layer add desktop` in its folder. For a VM with its own copy, bring its commits back, then run these in a terminal in its folder:

```sh
devvm clone off
devvm layer add desktop
devvm clone on
```

Either way devvm makes the VM again, so it keeps its home folder but loses Docker's data and programs installed outside the home folder. To give every new VM a desktop, pick the layer in `devvm setup`.

In the iPhone app, tap the VM under **VMs** on the Servers page and choose **Open SSH Terminal**.

## Git on your Mac

This matters only for VMs that share your files. A VM with its own copy adds a Git remote to your repository, which `devvm clone fetch` brings its work through, and changes nothing else there.

On a Mac, devvm's [Git protection](https://devvm.dev/docs/safety/git-protection/) is on by default for shared folders. It locks the Git settings and hooks of the repositories in a VM's folder, so nothing in the VM can change what runs on your computer. The locks stay on while the VM is stopped. With them on, some Git commands don't fully work on your Mac:

- `git push -u` pushes, but doesn't save the upstream.
- `git config` and `git remote add` can't save to the repository.
- `git worktree remove` deletes the worktree's folder but not Git's record of it, so you can't delete its branch. `visor wt remove` checks for the lock first and leaves the worktree as it was. If the VM is the worktree's own, it deletes the VM first, which takes the locks off.

To take the locks off a VM, stop it and run this in its folder:

```sh
devvm git-protect off
```

devvm remembers the choice when the VM restarts. With the locks off, an agent in the VM can change a Git hook that later runs on your Mac, so leave them on for a VM whose agents you don't trust.

## What a VM doesn't protect

- With [Let VMs use your instances](/docs/settings/instances/#let-vms-use-your-instances) on, an agent in a VM can run commands on this computer and your linked instances, where it has your files and logins.
- A chat in a VM can change the memory it was given, and later chats on your computer read what it saved. If a cron reads untrusted text, look at its entries in **Settings, Memory** now and then, or switch those memories off.
- A VM that shares a folder can read and write all of it. One for `~/development` can change every repository there, Git hooks included. A chat's VM with its own copy can't.
- A project's Git hooks run on your computer, so Visor [skips them](#worktrees-that-share-a-vms-folder) in a worktree whose folder a VM shares. They still run in a checkout that isn't such a worktree but is in a folder a VM shares, and in submodules. Code in the VM can change what those hooks do.
- On a Mac, devvm locks the `.git` file of a worktree it shares, so code in the VM can't change it. On a Linux host where devvm can't lock files, it can. Git on your computer reads that file when you, Visor or the agent runs it there, so malicious code could use it to run a program on your computer.
- Code you bring back runs like any other code once you run it on your computer. Review it first. Opening a shared worktree's files on the **Code** page runs that project's lint, format and language server setup on your computer too.
- A VM reaches whatever its network tier allows, so an agent in it can send what it reads to those hosts.
- A VM has only the logins you give devvm, such as a coding agent's login or a [secret](https://devvm.dev/docs/cli/devvm_secret/) like a GitHub token. A running VM gets a new one within about a day, once nothing is working in it, or right away with `devvm host` in its folder. Without a secret, `git push`, `gh`, `npm publish` and `ssh` from inside fail as if you never signed in. With a GitHub token, code in the VM can push wherever that token allows, so limit it to the repositories you need.
- Anything in a VM can read the [ignored files you copy](#copy-ignored-files) there.
- Code in a VM can use your models for as long as your Visor is connected, but can't read their logins. See [models in a VM](#models-in-a-vm).
- If you gave devvm a Claude login yourself, code in a VM that has Claude Code can use the connectors you added in claude.ai, unless you run `devvm network deny mcp-proxy.anthropic.com` in the VM's folder.
- Visor gives a VM your login for a private registry when the project's `.npmrc` or `.yarnrc.yml` names one, so both Visor and the agent can install packages. For GitHub Packages that's `gh`'s token. Visor saves the login as a devvm secret, which devvm keeps on your computer (in the Keychain on a Mac). The VM only gets a placeholder, and devvm swaps in the login as requests leave for that registry.
  - For as long as the VM exists, anything in it can read from the registry as you, install scripts included. It can't read the login or publish with it. Visor deletes the secret with the last VM that uses it. If you deleted that VM with `devvm rm`, the secret goes the next time Visor deletes a VM.
  - A VM that shares your files can change which registries the project names. So it gets these logins only when Visor makes it. If the project needs another one later, or you made the VM yourself, run `visor vm logins '{"folder":"/path/to/folder"}'`.
  - A login you change on your computer reaches your VMs the next time Visor prepares a worktree in one, or connects to a chat's VM. A VM where a chat is working gets it within about a day, once nothing is working there.
  - devvm refuses some logins, such as one for a registry on a port other than 443, at an IP address or with a name that only works inside your network. Visor leaves that login out and carries on. If the install then fails, the error names the login.

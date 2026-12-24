# VMs

How chats and crons run inside [devvm](https://devvm.dev) VMs. The [user docs](../../apps/site/src/content/docs/docs/using/vms.md) say what it does for people; this page is how it's built.

## Two ways to use a VM

| What             | Where the agent runs | Files in the VM                       | Code                                             |
| ---------------- | -------------------- | ------------------------------------- | ------------------------------------------------ |
| A chat, a cron   | The VM's own Visor   | A clone, or the folder if it's shared | `apps/app/src/server/vm-visors`                  |
| A ticket, a todo | This computer        | The folder, shared with this computer | `packages/cli-shared/src/managed/vms`, `vm exec` |

One devvm VM belongs to one folder. A chat's VM belongs to its project's folder, or to a worktree that Visor makes for it.

`GET /api/chats/runs-in` says where a new chat can run and where it does when nothing is picked. Every client shows that answer, so the rules live only in `vm-visors/runs-in.ts`. A client sends `vm` only once a person picked one.

## A chat in a VM

1. `start.ts` starts the chat. If the VM is connected, it asks the VM's Visor right away. If not, it saves the chat in `vm-visors/starting.json` and lists it at once, then makes or starts the VM in the background. The chat keeps its key from the first moment, and the VM's Visor starts a key only once, so Visor can carry on after a restart. When something fails, the chat stays listed with its message and the reason, to try again or remove.
2. `guest.ts` checks that there's a copy of Visor for the VM, makes the VM with `visor managed prepare` (`clone: true`), copies Visor's Linux package into `~/.visor-vm`, starts it and opens an SSH tunnel to its port 3141. The VM's Visor has a password that only this computer keeps, in `vm-visors/<vm>.password`. That file exists once the VM has its whole clone, so a VM without one is set up again.
3. `middleware.ts` and `requests.ts` pass on requests that name a VM's chat or directory. `forward.ts` sends them through the tunnel.
4. `follow.ts` reads the VM's own chat list and keeps a copy in `vm-visors/chats.json`, so chats stay listed while their VM is stopped. At startup, and when a tunnel drops, it reconnects to running VMs that have open chats. `watch-vms.ts` does the same when a person starts a VM in a terminal: devvm writes its SSH config again each time a VM starts or stops, so watching that file is enough.
5. `removal.ts` removes a chat. With the last chat of a worktree made for a VM, it brings the commits back to the worktree's branch, then deletes the VM and the worktree. It refuses while files in the VM or in the worktree here aren't committed, and keeps a worktree that a chat here still uses.
6. `bring-back.ts` fetches a VM's commits when asked. It fast-forwards a worktree's branch, and only names the branches of a project's own checkout.
7. `deletion.ts` deletes a VM from Edit project. devvm checks the clone for commits that weren't fetched, but not the worktrees beside it, so Visor asks the VM's own Visor about uncommitted files in all of them first.

Acting on a chat (a message, an answer, archive, snooze) or pressing **Start the VM** starts a stopped VM. Looking at a chat doesn't.

What a VM is busy with, or that it's stopped, goes out with the chat list as `vmState`. Clients never ask for it on a timer.

The VM's Visor never cleans up old chats, because it doesn't know what the owner pinned, linked or set here.

It also leaves out the tools that reach the owner's own things, such as crons and the calendar, because its profile has none of them (`createOwnerExtensions` in `runtime/extensions.ts`). `agent-section.ts` tells the agent that it's in a VM, and whether its files are a copy.

## What a VM gets of the owner's

`owner-profile.ts` gives the VM's Visor what a chat here would have, over the tunnel. It never starts a VM for that and never asks on a timer.

| What                                                         | When                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------- |
| AGENTS.md, the port range                                    | At each connect                                            |
| The owner's skills                                           | At each connect                                            |
| Claude Code's models, the owner's own subagents and councils | At each connect and before each new chat                   |
| The settings in `agentSettings` (`server/settings/scope.ts`) | At each connect and when they change here                  |
| Memory                                                       | At each connect, before each new chat, and when it changes |
| The places outside the VM that it may use                    | At each connect and when they change                       |

A project's subagents are among its files, so a VM has those already. A setting that's cleared here is cleared there too.

A VM's own list of models can miss a model that its Claude Code does run when asked by name. A model from another provider is refused before anything is made (`packages/shared/src/vms/vm-models.ts`).

### Skills

`skills/given-skills.ts` collects the files and `put.ts` sends them over SSH as one archive, the way Visor itself gets there. The VM keeps the hash of the last one, so skills that didn't change aren't sent. They go in `~/.visor-vm/skills`, which `readSkills` reads after the VM's own skills directory. The first skill of a name counts, so the VM's own wins. A link in a skill is followed only while it stays in that skill or the skills directory.

### Memory

The files here are the only real copy. The VM's Visor keeps what it was given, and the changes that aren't confirmed yet, in one document (`memory/given.ts`).

- `owner-memory.ts` picks the memories from what this computer knows: `PROJECTS.md` and the memory of each project in the VM's folder, or of the project a worktree belongs to. The VM of crons without a project gets `SOUL.md`, `USER.md` and `MEMORY.md` instead. The VM has no way to ask for one. A project's memory comes with its folders, because a worktree has another path than its project.
- A file that's edited by hand has no event, so it goes along with the next chat, connect or change.
- A chat's change goes into a waiting list in the VM. The chats there read what was given with the waiting changes on top.
- The VM's Visor sends the list as a `vm-memory` event on `/api/events`, which `follow.ts` reads already. It sends the list again whenever a stream opens or the list changes.
- This computer applies each change to its entry through the queue, limits and verdict cleanup that Settings uses. It writes the change's key to `vm-visors/memory.json`, so one that comes twice is applied once. Then it gives the memories again with those keys, and the VM takes them off its list.
- If an entry was changed here before a VM's rewrite of it arrives, both texts stay.
- A change that's refused comes off the list too, with a warning in the log. That happens when the memory is full, switched off or not one the VM was given. When a file can't be written, the change stays in the VM until the next event.

## A cron in a VM

The schedule and the script stay here. Only the chat goes to the VM.

- `crons/run-chats.ts` starts and continues a run's chat in the Visor it's called in. This computer calls it for its own crons, and the VM's Visor calls it for its host's, so a run is unattended and archives the same way in both.
- `cron-runs.ts` picks the VM and starts the run through `start.ts`. A project uses what `runs-in.ts` answers for its chats. Crons without a project share the VM at `<profile>/vms/crons`, which `guest.ts` makes with `visor vm create` because that folder is no repository.
- A run always waits in `starting.json` first. When Visor quits, the start carries on afterwards and the retried run joins it by its key. When a cron is switched off mid-start, the start is dropped.
- `turns.ts` answers whether a chat still works from the list its VM pushes, and wakes the VM only to read a finished reply. A finished run is archived by the VM's own Visor, so archiving never starts a VM.

## Work outside the VM

With **Let VMs use your instances** on in Settings, Instances, a chat in a VM can start chats, runs and commands on this computer, on linked instances and in other VMs. The VM can't reach any of them itself, so its Visor asks this one.

- `vm-outside/places.ts` works out the places each VM may use. A place is a name and a made-up address, so the VM never gets the real one. The VM that crons share gets none.
- The VM's Visor holds each request and sends a `vm-asks` event on `/api/events`, which `follow.ts` reads. `vm-runs/answer-asks.ts` then fetches the waiting requests and posts the answers back.
- `vm-outside/calls.ts` checks each request before passing it on. New work needs a place the VM has now and a chat that is in that VM, and a run or command needs a repository the VM works on. `sends.ts` limits how much a VM can start.

`vm-runs` also starts runs and commands inside a VM, for this computer and linked instances.

## A worktree in a VM

A ticket's agent edits files here and runs only commands in the VM, so it needs a VM that shares its folder. `visor vm exec` refuses a VM with its own copy.

## Registry logins

`registry-logins.ts` in `packages/cli-shared/src/managed/vms` gives a VM devvm's placeholders for the owner's registry logins, so packages install whoever asks for them, Visor or the agent. Preparing a VM gives them before the first install. `visor vm logins` gives them again each time this computer connects to a chat's VM, so a login changed here reaches it.

- Only a registry that the repository's own `.npmrc` or `.yarnrc.yml` names gets a login.
- `giveVmLogins` in `vms/devvm.ts` saves each one as a devvm secret named `visor-login-<hash>`, for its registry's host and for `GET` and `HEAD` only. devvm allows one secret for a variable, so all VMs share it. `removeVm` deletes the ones no VM uses any more.
- The placeholders go in the VM's `~/.npmrc`, and other lines there stay. The one for GitHub Packages is also in `NODE_AUTH_TOKEN`, unless a secret of the owner's own already fills that variable. devvm sets that in login shells only, so installs run through `bash -lc`, as the agent's commands do.

devvm fills the placeholder in inside `Bearer` and `Basic` headers, which npm, pnpm, Yarn and Bun were checked to send.

## Paths

A clone has the same path in the VM as the folder it came from. To tell them apart, this computer shows a VM's path with `/in-vm` in front (`packages/shared/src/vms/in-vm.ts`). Only the server takes it off again, when it passes a request on.

## What a VM may say

An agent in a VM can change the Visor there, so nothing it answers is trusted:

- `chat-list.ts` drops a chat whose key is on this computer's board or belongs to another VM.
- `shown-here.ts` sets where a chat runs from what this computer knows, and drops directories outside the VM and links to chats elsewhere. Only a chat this computer started as a cron's is shown as one.
- `forward.ts` lets only JSON, event streams and pictures through, never HTML, cookies or redirects.
- `owner-memory.ts` checks which memory a change is for, and refuses `SOUL.md` and any memory that VM wasn't given.
- `files.ts` sends only files that were uploaded here, never another path a message names. The copy here takes the ID of the one in the VM, so a message shows its files without asking the VM. It goes when the chat is removed.
- `guest.ts` opens only the ports this computer keeps for the VM (`vm-ports.ts`), at each connect. A server on any other port stays in the VM, so it can't take a port that an app here uses.
- `visor managed publish` gives a VM's dev servers their `.localhost` names here. It takes service names and ports from the VM, refuses ports outside that range, and works out the names itself.

## The Linux package

It's the Linux download [for the terminal](../../apps/site/src/content/docs/docs/install/terminal.md): one file for people and VMs. `apps/app/desktop/terminal-package/pack.ts` builds it in a directory of its own, so it never changes a `dist` that a running Visor serves. The unpacked folder is laid out like a checkout, and the build it records in `apps/app` tells them apart (`unpackedDownload` in `packages/shared/src/build/terminal-package.node.ts`).

```sh
bun run --cwd apps/app terminal:package                                  # for this computer's VMs, into the default profile
bun run --cwd apps/app terminal:package --release linux-arm64 linux-x64  # into desktop-release
bun run --cwd apps/app terminal:package --release macos-arm64            # on a Mac, signed with VISOR_SIGN_IDENTITY or ad hoc
```

An installed app downloads its version from the GitHub release. The `.sha256` beside it starts with the commit it was built from, and an app built from another commit refuses it. A checkout packs its own copy when it first needs one, and `bun run desktop:install` packs one when devvm is installed.

## Tests

Tests never run devvm, `ssh` or a real model. They use stand-ins for `ssh`, the `visor` CLI and the VM's Visor, so check a change to `guest.ts` by hand with a real VM too.

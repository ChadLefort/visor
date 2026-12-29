# VMs

How chats, tickets and crons run inside [devvm](https://devvm.dev) VMs. The [user docs](../../apps/site/src/content/docs/docs/using/vms.md) say what it does for people; this page is how it's built.

## What runs in a VM

The VM's own Visor runs the agent, for chats, tickets, todos and crons (`apps/app/src/server/vm-visors`). The files are the VM's own copy, or the folder itself if the VM shares it. This computer never runs an agent whose commands go into a VM.

| What                  | Its worktree in the VM's copy           | Code                                  |
| --------------------- | --------------------------------------- | ------------------------------------- |
| A chat, a cron        | The copy itself, or one the chat makes  | `vm-visors`                           |
| A ticket, a todo      | One of its own, in `.worktrees/`        | `vm-tickets`, `vm-branches`           |
| A `visor wt` worktree | The copy of a VM made for that worktree | `packages/cli-shared/src/managed/vms` |

One devvm VM belongs to one folder: a project's, or a worktree that Visor makes for **New VM** or `visor wt`.

`GET /api/chats/runs-in` says where a new chat or ticket can run and where it does when nothing is picked. Every client shows that answer, so the rules live only in `vm-visors/runs-in.ts`. A client sends `vm` only once a person picked one.

## A chat in a VM

1. `start.ts` starts the chat. If the VM is connected, it asks the VM's Visor right away. If not, it saves the chat in `vm-visors/starting.json` and lists it at once, then makes or starts the VM in the background. The chat keeps its key from the first moment, and the VM's Visor starts a key only once, so Visor can carry on after a restart. When something fails, the chat stays listed with its message and the reason, to try again or remove.
2. `guest.ts` checks that there's a copy of Visor for the VM, makes the VM with `visor managed prepare` (`clone: true`), copies Visor's Linux package into `~/.visor-vm`, starts it and opens an SSH tunnel to its port 3141. The VM's Visor has a password that only this computer keeps, in `vm-visors/<vm>.password`. That file exists once the VM has its whole clone, so a VM without one is set up again.
3. `middleware.ts` and `requests.ts` pass on requests that name a VM's chat or directory. `forward.ts` sends them through the tunnel.
4. `follow.ts` reads the VM's own chat list and keeps a copy in `vm-visors/chats.json`, so chats stay listed while their VM is stopped. At startup, and when a tunnel drops, it reconnects to running VMs that have open chats. `watch-vms.ts` does the same when a person starts a VM in a terminal: devvm writes its SSH config again each time a VM starts or stops, so watching that file is enough.
5. `removal.ts` removes a chat. With the last chat of a worktree made for a VM, it brings the commits back to the worktree's branch, then deletes the VM and the worktree. It refuses while files in the VM or in the worktree here aren't committed, and keeps a worktree that a chat here still uses.
6. `bring-back.ts` fetches a VM's commits when asked. It fast-forwards a worktree's branch, and only names the branches of a project's own checkout.
7. `deletion.ts` deletes a VM from Edit project. devvm checks the clone and the worktrees inside it for uncommitted files, and the clone for commits that weren't fetched. Visor 0.3.0 and older put a VM's worktrees beside the clone, where devvm doesn't look, so Visor still asks the VM's own Visor about those first.

devvm renews a VM's certificates, and gives it a login made since, only at a launch, and `ssh` isn't one. Without a launch for 30 days or more, the logins that devvm fills in, for a private registry or a GitHub secret, stop working in the VM. Models don't need them. So `launches.ts` runs `devvm host` on a running VM at each connect and about once a day while it's connected. That doesn't restart the VM or close its SSH connections. It can start devvm's proxy again though, about every three weeks for a new certificate or after a devvm update, and that cuts what the VM has open through it. So it waits while a chat, run or command works there. A launch also stops a VM whose network tier isn't enforced.

Acting on a chat (a message, an answer, archive, snooze) or pressing **Start the VM** starts a stopped VM. Looking at a chat doesn't.

What a VM is busy with, or that it's stopped, goes out with the chat list as `vmState`. Clients never ask for it on a timer.

The VM's Visor never cleans up old chats, because it doesn't know what the owner pinned, linked or set here.

It also leaves out the tools that reach the owner's own things, such as crons and the calendar, because its profile has none of them (`createOwnerExtensions` in `runtime/extensions.ts`). `agent-section.ts` tells the agent that it's in a VM, and whether its files are a copy.

## What a VM gets of the owner's

`owner-profile.ts` gives the VM's Visor what a chat here would have, over the tunnel. It never starts a VM for that and never asks on a timer.

| What                                                                   | When                                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| AGENTS.md, the port range                                              | At each connect                                                     |
| The owner's skills                                                     | At each connect                                                     |
| The models it can use                                                  | At each connect, before each chat and message, and when they change |
| The owner's own subagents and councils                                 | At each connect and before each new chat                            |
| The settings in `agentSettings` (`server/settings/scope.ts`)           | At each connect and when they change here                           |
| Memory                                                                 | At each connect, before each new chat, and when it changes          |
| The places outside the VM that it may use                              | At each connect and when they change                                |
| Claude Code's own note, with the folder Visor runs in and the platform | In each reply of a Claude Code model                                |

A project's subagents are among its files, so a VM has those already. A setting that's cleared here is cleared there too.

The settings go with the default model that a chat here would start on, which can come from Pi's own settings. If VMs can't run that one, the VM gets no default and uses the first model it has. A chat or cron without a model of its own does the same.

### Models

A VM has no model login. Its Visor asks this computer for each answer (`server/vm-models`). A provider works there when its calls are known to run no tools on this computer: the ones built into Pi, the ones in Pi's `models.json`, and Visor's own Claude Code. One that a Pi package adds doesn't, because it can be an agent that runs its own tools. `refusedForVm` in `offers.ts` decides that for the list and for each call.

1. `offers.ts` lists the models to give: names, limits and prices, never an address or a header, because those can hold a login. The VM saves them, and `given.ts` makes them its only Pi providers. It never reads `auth.json`, `models.json` or the default model in the VM's own Pi folder. A provider whose login can't be checked just now stays on the list, and a call goes ahead without a check. The VM of an older Visor has no saved list, so after an update its chats carry on only once it has one.
2. A call goes through Pi's `streamProxy` to a listener on the VM's loopback address (`calls.ts`), which only that process has the token for. It waits there, and the VM's Visor sends a `vm-model-calls` event on `/api/events`. `sessions.ts` notes the chat and fast mode, which `streamProxy` leaves out.
3. `answer-calls.ts` fetches the waiting calls one by one and has up to 16 running at once for a VM, and fetches another only while they hold up to 64 MB together. `run-call.ts` runs each. An error goes back without logins and addresses, and cut to 2,000 characters. The events go back as the body of one `POST`. A stop in the VM or a dropped connection ends that request, which stops the model here.

`streamProxy` drops fields that a provider needs when its reply comes back as history, such as redacted thinking and Claude Code's replay record. So the last event also carries the whole message, and the VM uses that one.

Bun ends a request that's silent for 5 minutes, so both sides send a comment line every 15 seconds. It also gives up on an answer after 5 minutes while the body is still being sent, so `guest.ts` turns that timeout off for a streamed body. A call waits for this computer as long as the VM's Visor runs. That Visor stops itself once this computer has been gone for 5 minutes, and the next connect starts it again, so its work carries on. A call that's cut off ends as a dropped connection, which the usual retry picks up.

Antigravity isn't available in VMs yet. Its agent runs its own tools, so it would have to run inside the VM, and there's no safe way to give it the owner's Google sign-in there. A model that VMs can't run is refused before anything is made. `requireModelForVm` in `offers.ts` does that wherever a chat, run, part or cron can name one, and waits until Pi's packages are loaded. `packages/shared/src/vms/vm-models.ts` has the reasons, and clients show them from there.

A council or subagent file can name an Antigravity model all the same. `replaced.ts` picks what runs in its place, for both: the same model ID from the `google` provider, or the chat's own model. `lineupHere` in `council/sources.ts` first leaves out council members without a match while another of their role runs. It's a `note` on the proposal, not a `problem`, so Start and Auto go ahead. A run keeps those notes, corrects them when a member starts, and clients show them on the report. An Antigravity model picked on the council's card, or for the work itself, is refused.

Image generation works only with a login of the VM's own, as before.

This computer counts each call when it ends (`countInVm` in `usage-history/service.ts`), under the VM chat that asked, from what the provider reported. The VM's own numbers are never read. A chat's subagents, council members and summaries count in that chat.

Two things are counted less exactly. A reply that's cut off counts what the provider had reported by then. OpenAI reports nothing before the end, so such a reply counts with pi-ai's estimate, as if nothing came from the prompt cache. A summary that goes on after the VM's Visor restarted counts as other work in the VM, because `sessions.ts` keeps in memory which chat a session belongs to.

Which chat a call is for and whether it uses fast mode is what the VM says. Code in the VM may spend the owner's plan anyway, so neither is checked, except that the chat has to be in that VM.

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

## A ticket in a VM

The VM's Visor runs the whole ticket, with the same engine and stages as here. This computer keeps a small grant per ticket (`vm-tickets/grants.ts`): its VM, project, repository, workflow, mode, last approved stage, and the branches and pull requests it published. The owner's own requests change it (`owners-changes.ts`), never the VM.

1. `place.ts` picks the VM: the one the start names, or the project's. A ticket that's on this computer's board already stays here. `tickets.ts` then starts it through `vm-visors/start.ts`, so it's saved and listed like a chat.
2. Before each start in a VM with its own copy, `vm-branches/work.ts` sends the owner's local default branch, without a fetch, as `refs/remotes/origin/<branch>` in the copy. New worktrees start from it. `project-files` gives the ignored files the owner picked, watches them here, and gives them again when they change. A file that the agent changed is never overwritten.
3. When a ticket moves to another stage or finishes, `bring-ticket.ts` fetches its commits and moves the branch of the same name here. It moves only a branch that Visor put where it is and that no worktree has checked out. Otherwise the commits stay in the VM's remote-tracking branch, and the ticket gets a note.
4. Without a GitHub token in the VM, the agent's `pull_request` and `jira` tools send an ask (`ticket-asks.ts`). `allowed.ts` checks it against the grant, and `publish.ts` and `read-pull.ts` do the work with this computer's logins. The push skips the project's hooks, because they ran in the VM.
5. Removing one brings its commits back, then removes its worktree in the VM.

### Work from before

Visor 0.3.0 ran a ticket's agent here and sent its shell commands into a VM that shared the worktree. Such an item still has `workspaceRuntime: 'vm'` in its own `ItemDoc`, which nothing sets any more. `vms/runs-here.ts` holds it: before the harness resumes, a run under way is stopped, and staged work is marked blocked. After that, messages, approvals, shell commands, councils, splits and every tool call are refused with one sentence. The only way on is to remove the item and start it again. Its `WorkspaceDoc` keeps `mode: 'vm'`, so its hooks stay off and removing it deletes a VM made for it. The worktree stays on disk with its branch, commits and changes that aren't committed.

An older app can still send `workspaceRuntime` when it starts a ticket. That's refused too. So is work that nobody placed, such as a chat an agent starts, in a project that runs in a VM (`requireProjectHere`).

## A worktree that shares a VM's folder

`visor wt` in Visor 0.3.0 made these, and a VM that a person made on a parent folder holds any worktree inside it.

Git on this computer skips the project's hooks in a worktree while a VM shares its folder, because code in the VM can change what they run. That's the one rule, whether Visor or a person made the VM (`vmsSharing` in `packages/shared/src/vms/vm-holds.ts`). `packages/shared/src/git/project-hooks.node.ts` turns the hooks off and on again:

- `visor managed prepare` and `visor vm create` turn them off before they make or prepare a VM that shares the folder.
- Visor turns them off when it starts, and when it notices a new VM (`workspaces/vm-worktrees.ts`). That covers a VM made with `devvm` itself.
- When a ticket's worktree is prepared again, Visor asks devvm whether a VM shares it. If devvm can't say, the hooks stay off.
- `visor vm remove` and `visor managed remove` turn them on again if no other VM shares the folder, also when the VM is already gone. So run `visor vm remove` in a worktree whose VM was deleted with `devvm rm`.

A hook that's turned on again is the file as the VM left it.

Visor's own hooks are in the profile, in `visor-hooks`, which no VM mounts. `passing` holds the ones that go on to the project's hooks, and `skipping` the ones that don't, so the check on pushes always stays. A worktree's `core.hooksPath` names one of the two, which is how the CLI finds them. Without Visor's hooks, the path is `/dev/null`. Hooks that Git's config names are turned off one by one, and `visor.skippedHook` in the worktree's config remembers which, so one the owner turned off stays off.

These settings are in the repository's Git directory. A VM made on a folder that holds the repository can write there when devvm's Git protection is off, so its code can turn hooks back on.

A skipped `pre-push` includes Git LFS's, so a push from here doesn't upload LFS files. Visor doesn't run `git lfs` itself, because it takes its server from `.lfsconfig` in the worktree, which the VM can change.

## Before a VM is deleted

`devvm rm` checks a copy and the worktrees inside it, and skips worktrees beside it, which Visor 0.3.0 made. It also runs last, after a chat is gone. So Visor looks first, in `vm-visors/unsaved.ts`, for both **Delete VM** and the last chat of a worktree's VM. The VM's Visor answers `POST /api/vm/unsaved` with every worktree that has uncommitted files or commits on no branch, wherever it is. If it can't answer, nothing is removed. **Delete VM** leaves the copy itself to devvm, which knows which of its changes came from this computer. It leaves a copy that has no chats and that Visor has no password for to devvm altogether, because Visor never used it.

## devvm

`vms/devvm.ts` in `packages/cli-shared` runs every devvm command, and needs devvm 0.2.2.

- `host`, `stop`, `restart`, `update`, `rm` and `desktop` get the path of the VM's folder, so they work from anywhere. devvm's other commands take no VM, so they run in the folder.
- A VM whose folder is gone, or on a disk that isn't connected, has `missing` in the list. devvm won't start it and deletes one with its own copy only with `--no-clone-check`, because its commits have nowhere to go. Visor never passes that flag. It refuses and gives the command to run in a terminal, where devvm asks first.
- devvm lists a VM with its name alone when it didn't finish making it, or can't read its `vm.json`. Only for the second does it print a warning, which names the file. `listVms` leaves both out. But when a caller asks about certain `folders`, one of them has no VM in the list, and devvm couldn't read one, it refuses with devvm's warning, because that VM could be the missing one. `findVm`, in the CLI and in the server, always asks that way. So no chat, removal or setup takes such a VM for a deleted one. Making a VM doesn't ask, and leaves it to devvm.
- With `"whole":true`, `visor vm list` lists those VMs too, with an empty `folder`. Forgetting the passwords and ports of deleted VMs needs only names, so it asks that way.
- `managed-vm.json` says with `made` that Visor made the VM. Only a VM it made for one linked worktree is deleted with `--no-export`.
- `visor vm rebuild` runs `devvm tools update` on a VM with its own copy, because `devvm update` refuses those. On a shared one it needs `"confirmed":true`, which the server passes on from the body of `POST /api/vms/rebuild` and never adds itself.
- `devvm update` makes a VM again only when its image or `devcontainer.json` changed, and `devvm layer add` when it adds a layer. That gives the VM a new disk and keeps its home folder, so Docker's volumes go, with the databases a provider's plan set up. Visor leaves the directory `/var/lib/visor-setup` on the same disk once the data is set up, and before a rebuild. When it's gone, the next `visor managed prepare`, `start` or `restart` sets the data up again (`finishVm`). When it's there, or Visor can't look, nothing is loaded over the data.
- `visor vm` writes what devvm warns about to stderr, and the server logs it.
- devvm restarts its port forwarder when a VM's ports change, which cuts open connections. So a start adds all its ports in one call, and only those that aren't listed yet. Stopping takes them out, because devvm gives no other VM a port that a running VM lists.
- `visor vm blocked` is `devvm network log --blocked --json`, without the hosts whose rule is in `devvm network --json` by now. `visor vm allow` adds the rule that devvm named for that block, so Visor writes no rules of its own.

## Registry logins

`registry-logins.ts` in `packages/cli-shared/src/managed/vms` gives a VM devvm's placeholders for the owner's registry logins, so packages install whoever asks for them, Visor or the agent. Preparing a VM gives them before the first install. `visor vm logins` gives them again when this computer starts a chat's VM, connects to one or launches one again (`launches.ts`), so a login changed here reaches it. After it connects, a running VM is launched in the background, so a chat doesn't wait for it. Giving them can start devvm's proxy again, which cuts the VM's open connections, so a VM where a chat works waits for its next launch. A login that devvm refuses is left out, and its reason goes in the log or beside the install's error.

- Only a registry that the repository's own `.npmrc` or `.yarnrc.yml` names gets a login.
- A VM that shares the folder can change those files. So it gets logins when Visor makes it, and later only new values for the ones it has (`"renews":true`). For another one, the owner runs `visor vm logins` with the folder, and the log and a failed install say so.
- `giveVmLogins` in `vms/devvm.ts` saves each one as a devvm secret named `visor-login-<hash>`, for its registry's host and for `GET` and `HEAD` only. devvm allows one secret for a variable, so all VMs share it. `removeVm` deletes the ones no VM uses any more.
- The placeholders go in the VM's `~/.npmrc`, and other lines there stay. The one for GitHub Packages is also in `NODE_AUTH_TOKEN`, unless a secret of the owner's own already fills that variable. devvm sets that in login shells only, so installs run through `bash -lc`, as the agent's commands do.

devvm fills the placeholder in inside `Bearer` and `Basic` headers, which npm, pnpm, Yarn and Bun were checked to send.

## Paths

Worktrees that the VM's Visor makes go inside its clone, in `.worktrees/`, which `guest.ts` adds to the clone's `.git/info/exclude`. The folders above a clone belong to root, and `devvm rm` checks only worktrees inside it. A VM that shares its folder keeps them beside the project, like this computer.

A clone has the same path in the VM as the folder it came from. To tell them apart, this computer shows a VM's path with `/in-vm` in front (`packages/shared/src/vms/in-vm.ts`). Only the server takes it off again, when it passes a request on.

## What a VM may say

An agent in a VM can change the Visor there, so nothing it answers is trusted:

- `call.ts` and `history.ts` in `vm-models` rebuild each model call from the fields they know. The model is looked up here by its provider and ID, so an address or header in the VM's copy does nothing. Only plain options go on, and a session's name gets the VM's in front, so it can't join another chat's. A past message can't add a tool, a file or another kind of item to the request, and Claude Code's replay record is kept only when every block in it is one that Claude writes. Prompts, answers and options are never logged. `limits.ts` refuses a call with far more messages, blocks or tools than a real chat has, because pi-ai repeats and compares those, so a few MB could take gigabytes or minutes.
- `answers.ts` reads up to 32 MB of an answer, and `forward.ts` passes on as much. A refusal's text is cut to 500 characters before it's shown or logged.
- `chat-list.ts` drops a chat whose key is on this computer's board or belongs to another VM, and keeps up to 5,000 chats of one VM.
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

An installed app downloads its version from the GitHub release. The `.sha256` beside it starts with the commit it was built from, and an app built from another commit refuses it. A checkout packs its own copy when it first needs one. For an app you built yourself, run `bun run --cwd apps/app terminal:package`.

## Tests

Tests never run devvm, `ssh` or a real model. They use stand-ins for `ssh`, the `visor` CLI and the VM's Visor, so check a change to `guest.ts` by hand with a real VM too.

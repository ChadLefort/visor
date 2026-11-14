# Agent VMs with Boxery

Exploration, 2026-11-08. Nothing here is built.

## Question

Should Visor's agents get their own VMs, and with what? The open question in [improvements](../improvements.md) named Boxery and DevVM as alternatives to dev containers, or to the shared desktop Agent Desktop uses.

## What Visor has today

- **Worktrees.** Each ticket works in its own Git worktree, on the host or in a dev container that `visor managed` runs. Agent shell commands go through `visor managed exec`; `git`, `gh` and `jira` stay on the host for the owner's logins. Dev containers aren't security sandboxes ([dev containers](../dev-containers.md)).
- **Shell sandbox.** Opt-in, mainly for crons. It hides named secret stores and leaves the rest of the machine open, by the owner's choice ([agent tools](https://visor.chadlefort.com/docs/using/agent-tools/)).
- **Agent Desktop.** Drives the owner's real Mac desktop. Tickets and tasks can't use it, because there's one desktop while their work runs in parallel. This is the real gap. The per-conversation Chrome tools already cover most web work in tickets.

## The two shapes

The choice comes down to where the agent runs.

- **Agent in Visor, VM as a tool (Boxery).** Pi Durable keeps the conversation, the workflow guard, approvals and logins on the host. The agent gets `vm_*` tools: create, screenshot, click, type, run a command. Visor's rules keep applying because the agent never leaves Visor.
- **Agent inside the VM (DevVM).** The agent runs in a VM per project folder. Visor can't see or guard it, and a Visor instance inside a VM would need a second database and, if linked, the owner's password and keys.

Boxery's shape is the one that fits Visor.

## Boxery

[Boxery](https://github.com/modem-dev/boxery) (npm `boxery-vm` 0.11.0, MIT, created 2026-10-31, "early-stage, experimental") gives agents throwaway Linux VMs on Lima (macOS) or libvirt (Linux).

- **Desktop.** A base image with XFCE, VNC, Chrome, Firefox, Node 24, pi and opencode, built once with `build-base` (about 3 minutes). Screenshot, click and type tools reach the VM's display; the owner can watch through noVNC. Guests are Linux only.
- **Sizes.** `small` is 2 vCPUs, 4 GiB RAM and 20 GiB disk; `standard` (the default) 4, 8 and 40; `large` 8, 16 and 80.
- **Lifecycle.** `new`, `fork`, `snap`, `revert`, `rm`, plus a pool of VMs leased with a time limit and reset to a clean image when released. On Lima a snapshot restarts the VM (about 10 seconds).
- **Secrets.** VMs get nothing by default. Grants add access: `github` lets the VM clone and push over HTTPS while the host proxies the owner's `gh` token, which never enters the VM (`--readonly` limits it to clone and fetch); `ssh-agent`, env vars and files can be granted too. Grants are never captured in snapshots.
- **How Visor would use it.** As an MCP server in `~/.pi/agent/mcp.json`, which Visor already reads, or through its pi extension, built against the same agent package Visor uses. No Visor code is needed to try it.

## A golden VM with the owner's setup

Boxery can't customize its base image build without forking it, and it has no first-boot hook or host folder mounts. A configured VM saved as a snapshot does the same job:

1. Create a `small` VM and grant it read-only GitHub access.
2. With `boxery run`, clone `~/homelab`, stow the dotfile packages a VM should have (shell, git config, editor; not machine-specific ones), and clone any repos to bake in.
3. Snapshot it: `boxery snap golden ready`.
4. Start each task from it with `boxery new t1 --from golden@ready`, or put it in the pool. Throw the VM away afterwards.

Keep this as a machine setup script outside this repository, and rerun it now and then: snapshots aren't patched.

Repos don't need syncing for the main use. The agent and the code stay in Visor, in the ticket's worktree, where Visor's diff, review and push flow sees them. The VM's desktop opens the app the worktree already serves on the host; Lima guests can still reach the host's services. Code inside the VM only matters for an app that has to be built there, and a `git fetch` when the VM starts covers that. A two-way sync would make a second copy of the code that Visor can't see.

## Where it can run

- **A Mac with 18 GB of RAM:** yes, with Lima, at the `small` size, even with Docker Desktop already holding a Linux VM.
- **A smaller Mac that runs the release package:** no; too little headroom.
- **A small Linux server without KVM** (`/dev/kvm` missing, 4 cores, 7 GB of RAM): no.

## Alternatives

- **DevVM** ([devvm.dev](https://devvm.dev/), v0.1, created 2026-11-06): agent inside the VM; a poor fit for the reasons above.
- **Tart** ([tart.run](https://tart.run/)): mature, and the only option here for native macOS apps, but at most two macOS VMs per Mac, a 25 GB image, and Accessibility approvals by hand.
- **Lima, UTM, OrbStack, Incus used directly:** mature, but Visor would write the glue Boxery already has.
- **Firecracker, E2B, Docker Sandboxes:** isolation without a desktop, or heavy self-hosting.

`agent-desktop` 1.2.0 (2026-11-05) now ships Linux builds, so the same tool could drive a Linux VM's desktop later. Visor bundles 0.10.1.

## Recommendation

Not yet for coding isolation: worktrees and dev containers already separate the work, and a VM would still route `git`, `gh` and `jira` back to the host.

For parallel desktop work, Boxery is the fit. Try it when a real task needs a GUI the Chrome tools can't drive:

1. Install `boxery-vm` on the larger Mac, build the base and the golden VM, and set `small` as the default size.
2. Add it to `~/.pi/agent/mcp.json` and try one task from a plain chat, not a ticket.
3. Judge it on whether it did something the Chrome tools couldn't, how much disk it used, and whether `boxery rm` cleans up.

If it earns its place, the only Visor change is letting the workflow guard allow `vm_*` tools in tickets. Pin a Boxery version; it breaks between releases.

## Sources

- https://github.com/modem-dev/boxery (docs: install, cli, security, pool, shapes) and https://www.npmjs.com/package/boxery-vm
- https://devvm.dev/ and https://github.com/devvmhq/devvm
- https://tart.run/licensing/ and https://tart.run/quick-start/
- https://github.com/vercel-labs/agent-desktop/releases

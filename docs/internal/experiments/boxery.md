# Agent VMs with Boxery

Exploration from 2026-11-08. Nothing here is implemented.

## Question

Should Visor give agents VMs, and with which tool? [Improvements](../improvements.md) noted Boxery and DevVM as candidates alongside dev containers and Agent Desktop.

## What Visor has today

- **Worktrees.** Tickets run in Git worktrees on the host or in a `visor managed` dev container. Shell commands route through `visor managed exec`, while `git`, `gh`, and `jira` stay on the host for owner logins. Dev containers are not security sandboxes ([dev containers](../dev-containers.md)).
- **Shell sandbox.** Opt-in (mainly for crons), hiding named secret stores while leaving the rest of the machine open ([agent tools](https://visor.chadlefort.com/docs/using/agent-tools/)).
- **Agent Desktop.** Drives the owner's single Mac desktop, so parallel tickets and tasks cannot use it. Per-conversation Chrome covers most web work, leaving parallel native GUI work as the main gap.

## The two shapes

The decision comes down to where the agent runs:

- **Agent in Visor, VM as a tool (Boxery).** Pi Durable keeps conversations, workflow guards, approvals, and logins on the host, while giving the agent `vm_*` tools (create, screenshot, click, type, exec). Visor's rules stay intact.
- **Agent inside the VM (DevVM).** Running the agent inside a per-project VM hides it from Visor's guards, and running Visor inside the VM would require a second database plus owner credentials.

Boxery matches Visor's architecture.

## Boxery

[Boxery](https://github.com/modem-dev/boxery) (`boxery-vm` 0.11.0, MIT, created 2026-10-31, early-stage) provisions throwaway Linux VMs on Lima (macOS) or libvirt (Linux).

- **Desktop.** Base image includes XFCE, VNC, Chrome, Firefox, Node 24, `pi`, and `opencode`, built once via `build-base` (~3 minutes). Tools screenshot, click, and type on the Linux display; the owner watches via noVNC.
- **Sizes.** `small` (2 vCPUs, 4 GiB RAM, 20 GiB disk), `standard` (default, 4/8/40), and `large` (8/16/80).
- **Lifecycle.** Supports `new`, `fork`, `snap`, `revert`, `rm`, and leased VM pools that reset on release. Snapshots on Lima restart the VM (~10 s).
- **Secrets.** VMs start empty. Optional grants proxy `github` HTTPS via the host's `gh` token (token never enters the VM; `--readonly` limits to clone/fetch) or pass `ssh-agent`, env vars, and files. Snapshots exclude grants.
- **Integration.** Runs via `~/.pi/agent/mcp.json` (already read by Visor) or its Pi extension, requiring no Visor code to trial.

## A golden VM with the owner's setup

Boxery lacks base-image customization, first-boot hooks, and host mounts, so build a reusable snapshot instead:

1. Create a `small` VM with read-only GitHub access.
2. Use `boxery run` to clone dotfiles, install VM-safe config (shell, git, editor), and clone needed repos.
3. Snapshot with `boxery snap golden ready`.
4. Launch tasks via `boxery new t1 --from golden@ready` or from the pool, then destroy on completion.

Keep this setup script outside this repo and rerun periodically since snapshots aren't patched.

Skip repo syncing for normal GUI tasks. Code stays in the host worktree where Visor's diff, review, and push flows work, and Lima guests can reach host dev servers directly. Only apps that must build inside Linux need a `git fetch` at VM start; two-way sync would create a hidden second copy.

## Where it can run

- **Mac with 18 GB RAM.** Works with Lima at `small` size, even alongside Docker Desktop.
- **Smaller Mac running the release package.** Not enough headroom.
- **Small Linux server without KVM** (no `/dev/kvm`, 4 cores, 7 GB RAM). Not supported.

## Alternatives

- **DevVM** ([devvm.dev](https://devvm.dev/), v0.1, 2026-11-06). Runs the agent inside the VM; poor fit.
- **Tart** ([tart.run](https://tart.run/)). Mature and only option for native macOS apps, but capped at 2 macOS VMs per Mac, 25 GB images, and manual Accessibility approvals.
- **Lima, UTM, OrbStack, Incus directly.** Mature, but Visor would have to build Boxery's tooling.
- **Firecracker, E2B, Docker Sandboxes.** Isolation without a desktop, or heavy self-hosting.

`agent-desktop` 1.2.0 (2026-11-05) adds Linux builds (Visor bundles 0.10.1), so it could drive a Linux VM desktop later.

## Recommendation

Skip for coding isolation. Worktrees and dev containers already isolate tasks, and VMs would still route `git`, `gh`, and `jira` to the host.

Try Boxery when a real task needs parallel GUI automation beyond Chrome:

1. Install `boxery-vm` on the larger Mac, build the base and golden snapshot, and default to `small`.
2. Add it to `~/.pi/agent/mcp.json` and test one task in a plain chat.
3. Evaluate whether it solved something Chrome couldn't, check disk usage, and verify `boxery rm` cleans up.

If adopted, the only Visor change is allowing `vm_*` tools in ticket workflow guards. Pin the Boxery version since releases break.

## Sources

- https://github.com/modem-dev/boxery (docs: install, cli, security, pool, shapes) and https://www.npmjs.com/package/boxery-vm
- https://devvm.dev/ and https://github.com/devvmhq/devvm
- https://tart.run/licensing/ and https://tart.run/quick-start/
- https://github.com/vercel-labs/agent-desktop/releases

# Dev container workspaces

The owner chooses **Host** (default) or **Dev container** beside Start on a Jira ticket or in chat details until a worktree is prepared. Agents cannot choose the runtime. A chat editing a repo directory stays on the host until it prepares a worktree.

The item saves `workspaceRuntime`, and preparation locks it into `WorkspaceDoc.mode` for that worktree. If prepare fails, or the CLI serves on the host when asked for a container, no worktree is claimed and the runtime can still change.

## Prepare, stop and remove

Visor invokes `visor managed`, which runs the first provider claiming the repo or falls back to `generic`. A provider without container support returns an error rather than falling back to Host. See [managed commands](managed-protocol.md) for schemas and [source and builds](managed-protocol.md#source-and-builds) for binary selection.

- `prepare` receives `mode: "host" | "container"` with repo, root, name, branch, and setup files; `start` repeats the saved mode.
- Both receive `host`, set to the lowercased ticket key or the branch sanitized to a DNS label (max 63 chars).
- Container starts omit `portRange` because the CLI allocates ports. Each service returns `origin` (proxy URL) and `port` (listening port); `start` and `status` also return `container: {project}` (Compose project).
- UI Stop ends the response and leaves services running. Backend shutdown calls `stop`, preserving data volumes.
- Remove calls `remove {workspace}` expecting `{removed: true}`, deleting the stack and volumes while keeping the worktree and branch. On host worktrees, Remove calls `stop`.
- Visor records ownership before preparing. A failed container prepare calls `remove` before releasing the claim; if `remove` also fails, the claim stays for shutdown or Remove. Shutdown waits for any in-flight prepare.
- Cleanup skips missing worktrees because the CLI needs checkout metadata to locate resources.

## Services and links

- The header shows service links beside Jira and PRs. A **Dev container** chip copies the Compose project name, and details list full URLs.
- **Open on phone** works on host worktrees only and requires a provider with [phone mode](managed-protocol.md#phone-mode) (`generic` refuses it).
- The `link` tool accepts `kind` (`ticket`, `pull_request`, `url`, or `container`), `target`, and optional `title`. `url` and `container` keep up to 12 deduplicated links (by kind and target); repeating a link updates its title, and `remove: true` deletes it.
- Managed resources appear automatically and clear on stop. Pi Durable owns persistence and cancellation, and the CLI owns container resources. Do not build a parallel recovery or permission layer.

## Agent commands

The workflow guard checks the raw bash command and stage, then the bash hook routes execution by saved runtime. Container commands pass JSON on stdin to `<cli> managed exec`, preferring `bash -lc` when available and falling back to `sh -lc`:

```json
{
  "workspace": "/path/to/worktree",
  "argv": [
    "sh",
    "-c",
    "if command -v bash >/dev/null 2>&1; then exec bash -lc \"$1\"; else exec sh -lc \"$1\"; fi",
    "pi",
    "bun test src/example.test.ts"
  ],
  "cwd": "."
}
```

- `cwd` is relative to the worktree root (resolving symlinks); a `cwd` outside the worktree runs on the host.
- Subagents inherit their primary conversation's workspace. Output, streaming, timeouts, and cancellation use the standard bash path; a stopped container exits 2 with a single stderr line.
- `git`, `gh`, `jira`, and `visor managed` stay on the host for owner logins, Git metadata, and service recovery. Mixing them with container commands (like `git status && bun test`) is rejected with a prompt to split them. Shell wrappers, `cd`, and `echo`/`printf` piping JSON to `managed` are allowed around host commands.
- File read and edit tools operate on the bind-mounted host worktree. Cron sandboxing is unchanged.

## Limits

- Tests run against a fake CLI; no real Docker stack, provider install, private package auth, migration, seed, or authenticated browser run has been tested here (see [validation status](managed-protocol.md#limits-and-validation-status)).
- The CLI owns images, dependencies, readiness, loopback ports, and volumes.
- Use relative paths. Visor does not rewrite absolute host paths, inspect package scripts, or proxy Git inside containers.
- Visor provides no container Git metadata mapping, Docker socket access, host LSP access to Linux dependency volumes, or browser emulator routing.
- Containers share the worktree, run install scripts, and access the network. They are not a security sandbox; the workflow guard remains the stage and publication guard.

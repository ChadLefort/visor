# Dev container workspaces

The owner picks **Host** (the default) or **Dev container** beside Start on a Jira ticket, or in a chat's details until a worktree is prepared. Agents can't choose the runtime. A chat editing a repository folder stays on the host until it prepares a worktree.

The item stores `workspaceRuntime`. Preparation saves it as `WorkspaceDoc.mode`, fixed for that worktree. A failed prepare, or a CLI that serves on the host when asked for a container, leaves no worktree claimed, so the runtime can change before the next try.

## Prepare, stop and remove

Visor runs `visor managed`, which picks a provider that claims the repository, or the generic one. A provider that can't do containers reports an error and never falls back to Host. The [managed command contract](managed-protocol.md) owns the fields, and [source and builds](managed-protocol.md#source-and-builds) covers which binary runs.

- `prepare` gets `mode: "host" | "container"` with the repository, root, name, branch and setup files. `start` repeats the saved mode.
- Both get `host`: the lowercased ticket key, else the branch as a DNS label of at most 63 characters.
- Container starts omit `portRange`, since the CLI allocates ports. A service's `origin` is the proxy URL and `port` the listening port. Start and status include `container: {project}`, the Compose project.
- The UI's Stop ends the response and leaves services running. Backend shutdown calls `stop`, which keeps data volumes.
- Remove calls `remove {workspace}` and expects `{removed: true}`. It deletes the stack and its data and keeps the worktree and branch. On the host, Remove calls `stop`.
- Visor records ownership before preparing. A failed container prepare calls `remove` before releasing the claim; if that fails too, the claim stays for shutdown or Remove to clean up. Shutdown waits for an in-flight prepare.
- Cleanup skips a missing worktree, because the CLI needs the checkout's metadata to find its resources.

## Services and links

- The header shows service links beside Jira and pull requests. A **Dev container** chip copies the Compose project name, and details list the full URLs.
- **Open on phone** is for host worktrees only, and needs a provider with [phone mode](managed-protocol.md#phone-mode). The generic provider refuses it.
- The agent's `link` tool takes `kind` (`ticket`, `pull_request`, `url` or `container`), `target` and an optional `title`. `url` and `container` keep up to 12 links, deduplicated by kind and target. Repeating a link updates its title, and `remove: true` removes it.
- Managed resources show up by themselves and clear when stopped. Pi Durable owns persistence and cancellation, and the CLI owns container resources. Don't add a separate recovery or permission system.

## Agent commands

The workflow guard checks the original bash command and stage, then the bash hook routes it by the saved runtime. Container commands go to `<cli> managed exec` as JSON on stdin:

```json
{
  "workspace": "/path/to/worktree",
  "argv": ["sh", "-lc", "bun test src/example.test.ts"],
  "cwd": "."
}
```

- `cwd` is relative to the worktree root, and folder matching resolves symlinks. A cwd outside the worktree runs on the host.
- Subagents use their primary conversation's workspace. Output, streaming, timeouts and cancellation use the normal bash path. A container that isn't running returns exit 2 and one stderr line.
- Git, `gh`, `jira` and `visor managed` commands stay on the host, for the owner's logins, Git metadata and so an agent can recover its own services. A script that mixes them with container commands, like `git status && bun test`, is refused with an instruction to split it. Shell wrappers, `cd`, and `echo` or `printf` feeding managed its JSON are fine around host commands.
- File read and edit tools use the bind-mounted host worktree. Cron sandboxing is unchanged.

## Limits

- Tests use a fake CLI. No real Docker stack, provider install, private package auth, migration, seed or authenticated browser run has gone through this integration. See [CLI validation status](managed-protocol.md#limits-and-validation-status).
- The CLI owns images, dependencies, readiness, loopback ports and volumes.
- Use relative paths. Visor doesn't rewrite absolute host paths, inspect package scripts or proxy Git inside them.
- Visor adds no container Git metadata mapping, Docker socket access, host LSP access to Linux dependency volumes or browser emulator routing.
- Containers share the worktree, can run install scripts and reach the network. They are not a sandbox; the workflow guard stays the stage and publication guard.

# Dev container workspaces

The owner chooses **Host**, the default, or **Dev container** beside Start on each Jira ticket or Board task. Chats offer the choice in details until a worktree is prepared. Agents cannot choose the runtime. Chats editing a repository folder stay on the host until they prepare a worktree.

The item stores `workspaceRuntime`. Preparation saves it as `WorkspaceDoc.mode`, fixed for that worktree and read-only in details. Items without a choice use Host. A prepare that fails, or a CLI that serves on the host when asked for a container, leaves no worktree claimed, so the runtime can change before the next try.

## Prepare and stop a workspace

Visor uses `visor managed`, which picks the provider a visor of your own claims a repository with, or the generic one. Each can support containers. An unsupported provider reports an error; it never falls back to Host. See the [managed command contract](managed-protocol.md) for fields, installation and resource handling, and [source and builds](managed-protocol.md#source-and-builds) for binary selection and retired executable settings.

- `prepare` receives `mode: "host" | "container"`, source repository, root, name, branch and setup files. `start` repeats the saved mode.
- Both receive `host`, the lowercased Jira or linked ticket key, otherwise the branch normalized to a DNS label of at most 63 characters.
- Container starts omit `portRange`; the CLI allocates ports. Service `origin` is the proxy URL, while `port` remains the listening port. Start/status include `container: {project}` with the Compose project name.
- The UI's Stop ends the response and leaves services running. Backend shutdown calls managed `stop`, retaining container data volumes for restart.
- Remove calls container `remove {workspace}` and expects `{removed: true}` in the result envelope. It deletes the stack and data but keeps the worktree and branch. Host removal calls `stop`.

Preparation may start infrastructure without apps. Visor records ownership before preparation and tracks the in-flight operation. A failed container prepare calls `remove` before letting the claim go; if that fails too, the claim stays and shutdown or Remove cleans up. Shutdown waits for an in-flight prepare. Cleanup skips a missing worktree directory because the CLI needs that checkout's metadata to find resources.

## Find services and linked resources

The header beside Jira and pull requests shows service links, in a menu when there are several. A **Dev container** chip copies the Compose project name. Details list full URLs and the project name.

Host worktrees also offer **Open on phone** for each running client, with local network URLs in the header and details; a provider without [phone mode](managed-protocol.md#phone-mode), like the generic one, refuses it. Phone mode is unavailable for containers.

Agent-linked resources appear in both places. The `link` tool accepts `kind`, `target` and optional `title`:

| Kind               | Target and behavior                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `ticket`           | Links a Jira key                                                                                                                   |
| `pull_request`     | Selects a GitHub PR                                                                                                                |
| `url`, `container` | Keeps up to 12 links, deduplicated by kind and target, newest last. Repeating a link updates its title; `remove: true` removes it. |

Managed resources appear automatically and clear when stopped. Startup progress and failures use workspace tool output. Pi Durable owns conversation persistence and cancellation; the CLI owns container resources. There is no separate recovery or permission system.

## Run agent commands

The workflow guard checks the original bash command and stage before the bash preparation hook selects the saved runtime. Container commands go to `<cli> managed exec` as JSON on stdin:

```json
{
  "workspace": "/path/to/worktree",
  "argv": ["sh", "-lc", "bun test src/example.test.ts"],
  "cwd": "."
}
```

`cwd` is relative to the worktree root; folder matching resolves symlinks. Subagents use their primary conversation's workspace. Output, exit codes, streaming, timeout and cancellation use the existing bash execution path. Exec has no JSON response; a non-running container returns exit 2 and one stderr line.

### Keep owner commands on the host

Git, `gh` and `jira` stay on the host for owner logins and Git metadata, and so do Visor's CLI's `managed` commands, like `visor managed status`, so an agent can recover its own container services. Run them separately from container commands. For example, use two bash calls rather than `git status && bun test`. Mixed scripts are refused with that instruction.

Shell wrappers, `cd`, and `echo` or `printf` feeding managed its JSON are supported around host commands. Pipelines involving other tools need separate calls. File read/edit tools use the bind-mounted host worktree. Cron sandbox behavior is unchanged.

## Experimental limits

- Fake CLI tests cover Visor's mode persistence, cleanup and routing. This integration did not exercise a real Docker stack, a provider's own install, private package authentication, migration, seed or authenticated browser E2E. See [CLI validation status](managed-protocol.md#limits-and-validation-status) for separate container checks.
- The CLI owns image selection, local dependencies, readiness, ephemeral loopback ports and volume retention/removal. It must support the repository's preparation and execution.
- Use relative paths. Visor does not rewrite embedded absolute host paths, inspect package-tool scripts or proxy Git calls inside them. A cwd outside the owned worktree retains host execution.
- Container Git metadata mapping, Testcontainers/Docker socket access, host LSP access to Linux dependency volumes and browser emulator routing are not added by Visor's integration.
- Containers share the worktree, may run install scripts and may access the network. They are not security sandboxes. The existing workflow guard remains the stage and publication guard.

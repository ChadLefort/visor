> **For humans only.** Agents may read this for context but must not create, remove or manage worktrees. In Visor, `prepare_workspace` sets up an agent's worktree.

# Worktree lifecycle

## Create a worktree

```bash
visor wt create                             # interactive
visor wt create PROJ-123                    # local ref; the name defaults to the ref
visor wt create PROJ-123 PROJ-123-fix       # local ref, then worktree name
visor wt create origin PROJ-123             # from origin
visor wt create origin PROJ-123 PROJ-123-fix
```

The arguments are `[local|origin] <ref> [name]`. The worktree goes in `<worktree.root>/<name>` from the visor config, or in a `<repo>.worktrees` folder beside the repository when the config sets no root.

Creation:

1. Creates the worktree from the base ref, creating the branch or reusing a local branch with the same name.
2. Symlinks every `AGENTS.md` and, when present, `.claude/`, `.codex/`, `.pi/`, `.tasks/`, `.vscode/` and `react-doctor.config.json` to the source checkout. Edits through these links change the source checkout and every worktree.
3. Copies `.env`, `.env.test` and `.env*.local` files, then every other untracked, non-ignored file from the source checkout. Don't leave secrets or scratch data in untracked paths.
4. Installs dependencies with the repository's package manager and rebuilds any native packages the repository needs.
5. Opens a Herdr workspace or tmux session with tabs for `nvim`, a shell and the `pi` coding agent. Outside a multiplexer, the shell wrapper changes into the new worktree.

## Remove a worktree

```bash
visor wt remove                 # interactive picker, can also delete the local branch
visor wt remove PROJ-123-fix    # by name; removes the worktree, keeps the branch
```

Agents in a Visor-prepared worktree use `managed restart` to recover services; see [commands.md](commands.md#manage-prepared-workspace-services).

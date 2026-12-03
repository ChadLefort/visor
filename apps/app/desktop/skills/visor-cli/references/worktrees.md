# Worktrees from visor wt

Agents never run `visor wt create` or `visor wt remove`. In Visor, `prepare_workspace` makes your worktree. Read this when you work in a worktree the owner made with `visor wt create`, or when the owner asks how these commands work.

## Create

```bash
visor wt create                          # opens the terminal UI
visor wt create fix-login                # an existing local branch; the worktree takes its name
visor wt create main fix-login           # a new branch fix-login from main
visor wt create origin fix-login         # from origin/fix-login
visor wt create origin main fix-login    # a new branch fix-login from origin/main
```

The arguments are `[local|origin] <ref> [name]`. The worktree goes in `<worktree.root>/<name>` when the config sets a root, and otherwise in a `<repo>.worktrees` directory beside the repository.

Creation runs these steps:

1. It checks out a branch named after the worktree. It reuses that local branch when one exists, or creates it from the ref.
2. It links every `AGENTS.md`, `.claude/`, `.codex/`, `.pi/`, `.tasks/`, `.vscode/` and `react-doctor.config.json` to the source checkout, unless the new checkout already has it. An edit through one of these links changes the source checkout and every other worktree.
3. It copies `.env`, `.env.test` and `.env*.local` files, then every other untracked file that Git doesn't ignore. It never overwrites a file the branch has. Don't leave secrets or scratch data in untracked paths of the source checkout.
4. It installs dependencies with the repository's package manager and rebuilds any native packages the repository needs.
5. Inside Rex, it opens a tab with panes for `nvim`, a shell running the start command and the `pi` coding agent. Outside Rex, the shell wrapper moves the shell into the new worktree.

## Remove

```bash
visor wt remove                 # opens a picker that can also delete the local branch
visor wt remove fix-login       # removes that worktree and keeps its branch
```

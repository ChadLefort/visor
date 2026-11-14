---
description: Manage dependent branches and stacked pull requests with gh stack. Use when creating, navigating, rebasing, syncing, submitting, merging, or restructuring a PR stack, or splitting multi-part work into reviewable layers.
metadata:
    author: github
    github-path: skills/gh-stack
    github-ref: refs/tags/v0.2.1
    github-repo: https://github.com/github/gh-stack
    github-tree-sha: bde7bcf5a96697d31aa55b33565fa0ff002167ca
    version: 0.2.0
    changes: Reworked for Visor. SKILL.md is shortened into references (operation rules, recovery and workflows), and it has a note on add-on skills.
license: MIT. See LICENSE.
name: gh-stack
---

# gh-stack

`gh stack` manages a linear chain of dependent branches and PRs, printed trunk-first: `(main) <- auth <- api`. Each branch maps to a PR based on the branch below it. Bottom is closest to trunk and merges first; top is furthest from it.

A project or team may keep an add-on skill with its own rules for this one. When the workflow or the owner names one, read it too and follow its rules on top of these.

- [Stack design](references/stack-design.md): how many layers, what belongs in each, and when work needs a separate stack. Read before creating a stack.
- [Operation rules](references/operation-rules.md): setup, non-interactive flags, remote selection, branch placement, JSON state, and constraints. Read before a mutating stack operation.
- [Workflows](references/workflows.md): the core create/submit loop, syncing, and merging. Read only the requested workflow.
- [Commands](references/commands.md): preconditions, side effects, atomicity, and ordering for each command.
- [Recovery](references/recovery.md) and [troubleshooting](references/troubleshooting.md): exit codes, rebase conflicts, squash merges, divergence, and restructuring.

Use `gh stack view --json` for inspection, `submit --auto` for non-interactive submission, `merge <target> --yes` instead of `gh pr merge`, and explicit arguments for `init`, `add`, and `checkout`. Never run TUI-only forms such as bare `view`, `switch`, or `modify`. Resolve multiple remotes explicitly; some commands require `remote.pushDefault` instead of supporting `--remote`. `gh stack <command> --help` is authoritative for flags; `gh stack help <command>` does not work.

A request to inspect a stack does not authorize installation, configuration changes, commits, pushes, merges, pruning, or removing tracking state. `sync`, `submit`, `merge`, and `link` can change remote state. Read their effects before running them. Preserve user Git naming and commit conventions over illustrative examples.

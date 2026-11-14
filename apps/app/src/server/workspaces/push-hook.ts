import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { captureGit } from '@/server/processes/git';

import { DEFAULT_BRANCHES, PUSH_HOOKS } from './git-policy';
import { ManagedError } from './managed-cli';

// The hooks git runs from its hooks folder in a working copy. Each passes on to the repository's
// own; reference-transaction and post-index-change, which run on every ref and index write, aren't
// taken over.
const HOOKS = [
  'applypatch-msg',
  'pre-applypatch',
  'post-applypatch',
  'pre-commit',
  'pre-merge-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-rebase',
  'post-checkout',
  'post-merge',
  'pre-push',
  'pre-auto-gc',
  'post-rewrite',
  'sendemail-validate',
];

/**
 * Every hook of a Visor worktree. Before a push, git hands pre-push each ref it's about to update, and
 * one landing on the default branch stops the push: main or master, or what the remote's HEAD
 * names, the same branches the guard refuses. Then the repository's own hook runs, from its
 * hooks path or its hooks folder.
 */
const hookScript = `#!/bin/sh
name=$(basename "$0")
here=$(cd "$(dirname "$0")" && pwd -P)

if [ "$name" = pre-push ]; then
  input=$(cat)
  defaults="${[...DEFAULT_BRANCHES].join(' ')}"

  for remote in "$1" origin; do
    head=$(git symbolic-ref --quiet --short "refs/remotes/$remote/HEAD" 2>/dev/null) &&
      defaults="$defaults \${head#"$remote"/}"
  done

  printf '%s\\n' "$input" | while read -r local_ref local_oid remote_ref remote_oid; do
    for branch in $defaults; do
      if [ "$remote_ref" = "refs/heads/$branch" ]; then
        echo "Visor never pushes the default branch ($branch). Push a feature branch instead." >&2
        exit 1
      fi
    done
  done || exit 1
fi

own=$(git config --show-scope --get-all core.hooksPath 2>/dev/null | grep -v '^worktree' | tail -n 1 | cut -f 2-)
[ -n "$own" ] || own="$(git rev-parse --path-format=absolute --git-common-dir)/hooks"
[ "$(cd "$own" 2>/dev/null && pwd -P)" != "$here" ] && [ -x "$own/$name" ] || exit 0

if [ "$name" != pre-push ]; then
  exec "$own/$name" "$@"
elif [ -n "$input" ]; then
  printf '%s\\n' "$input" | "$own/$name" "$@"
else
  "$own/$name" "$@" < /dev/null
fi
`;

const git = async (worktree: string, args: string[]) => {
  const result = await captureGit(['-C', worktree, ...args], { timeout: 10_000 });

  if (!result.ok)
    throw new ManagedError(
      `Visor couldn't add its pre-push hook to ${worktree}: git ${args.join(' ')} failed. ${result.stderr.trim()}`,
    );

  return result.stdout.trim();
};

/**
 * Points a worktree's hooks at Visor's own, through the worktree's config so the repository's other
 * checkouts keep theirs, which makes "never push the default branch" hold for any spelling of a
 * push, aliases included. The hooks live in the worktree's private git folder, outside its files.
 */
export const installPushHook = async (worktree: string) => {
  const folder = join(
    await git(worktree, ['rev-parse', '--path-format=absolute', '--git-dir']),
    PUSH_HOOKS,
  );

  await mkdir(folder, { recursive: true });
  await Promise.all(
    HOOKS.map(async (name) => {
      await writeFile(join(folder, name), hookScript);
      await chmod(join(folder, name), 0o755);
    }),
  );
  await git(worktree, ['config', 'extensions.worktreeConfig', 'true']);
  await git(worktree, ['config', '--worktree', 'core.hooksPath', folder]);
};

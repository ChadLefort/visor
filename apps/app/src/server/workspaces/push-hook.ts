import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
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

const OWNER_PUSH = 'VISOR_OWNER_PUSH';
const PASS_SECONDS = 60;

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * Every hook of a Visor worktree. Before a push, git hands pre-push each ref it's about to update, and
 * one landing on the default branch stops the push: main or master, or what the remote's HEAD
 * names, the same branches the guard refuses. The owner's own push from the Git panel goes through
 * with a pass: a file in `passes`, named by the push's ${OWNER_PUSH} and holding when it
 * expires, used once and good for a minute. `passes` is in Visor's profile, which the sandbox
 * hides from agents. Then the repository's own hook runs, from its hooks path or its hooks folder.
 */
const hookScript = (passes: string) => `#!/bin/sh
name=$(basename "$0")
here=$(cd "$(dirname "$0")" && pwd -P)

owner_push() {
  pass="$${OWNER_PUSH}"
  case "$pass" in ''|*[!0-9a-f]*) return 1 ;; esac
  [ \${#pass} -eq 64 ] || return 1
  file=${quoted(passes)}/"$pass"
  [ -f "$file" ] || return 1
  expires=$(cat "$file")
  rm -f "$file"
  case "$expires" in ''|*[!0-9]*) return 1 ;; esac
  [ "$(date +%s)" -lt "$expires" ]
}

if [ "$name" = pre-push ]; then
  input=$(cat)
fi

if [ "$name" = pre-push ] && ! owner_push; then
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
export const installPushHook = async (worktree: string, passes: string) => {
  const folder = join(
    await git(worktree, ['rev-parse', '--path-format=absolute', '--git-dir']),
    PUSH_HOOKS,
  );

  await mkdir(folder, { recursive: true });
  await Promise.all(
    HOOKS.map(async (name) => {
      await writeFile(join(folder, name), hookScript(passes));
      await chmod(join(folder, name), 0o755);
    }),
  );
  await git(worktree, ['config', 'extensions.worktreeConfig', 'true']);
  await git(worktree, ['config', '--worktree', 'core.hooksPath', folder]);
};

/**
 * Lets one push the owner asked for from the Git panel through the pre-push hook's default-branch
 * check: its `env` goes to that push alone, and `release` removes the pass if the hook didn't.
 */
export const ownerPushPass = async (passes: string) => {
  const pass = new Bun.CryptoHasher('sha256')
    .update(crypto.getRandomValues(new Uint8Array(32)))
    .digest('hex');

  const file = join(passes, pass);

  await mkdir(passes, { recursive: true, mode: 0o700 });
  await writeFile(file, String(Math.floor(Date.now() / 1000) + PASS_SECONDS), { mode: 0o600 });

  return { env: { [OWNER_PUSH]: pass }, release: () => rm(file, { force: true }) };
};

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { DEFAULT_BRANCHES } from '@visor/shared/git/default-branch';
import {
  LOCKED_HINT,
  PUSH_HOOKS,
  restoreProjectHooks,
  setHooksPath,
  skipProjectHooks,
  VISOR_HOOKS,
} from '@visor/shared/git/project-hooks.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { captureGit } from '~/server/processes/git';

import { ManagedError } from './managed-cli';

// oxlint-disable-next-line visor/comments
// The hooks git runs from a working copy's hooks directory. reference-transaction and post-index-change
// run on every ref and index write, so they aren't taken over.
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

const PASS_ON = `
own=$(git config --type=path --show-scope --get-all core.hooksPath 2>/dev/null | grep -v '^worktree' | tail -n 1 | cut -f 2-)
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

const hookScript = (passes: string, passesOn: boolean) => `#!/bin/sh
name=$(basename "$0")
here=$(cd "$(dirname "$0")" && pwd -P)

owner_push() {
  pass="$${OWNER_PUSH}"
  case "$pass" in ''|*[!0-9a-f]*) return 1 ;; esac
  [ \${#pass} -eq 64 ] || return 1
  file=${singleQuote(passes)}/"$pass"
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
${passesOn ? PASS_ON : ''}`;

export const hookGit = (worktree: string) => async (args: string[]) => {
  const result = await captureGit(['-C', worktree, ...args], { timeout: 10_000 });

  if (!result.ok) {
    throw new ManagedError(
      `Visor couldn't set up the Git hooks of ${worktree}: git ${args.join(' ')} failed. ${result.stderr.trim()} ${LOCKED_HINT}`,
    );
  }

  return result.stdout.trim();
};

type HookOptions = {
  passes: string;
  // oxlint-disable-next-line visor/comments -- what a VM that shares the folder can reach
  /** Code in a VM can change what the project's hooks run on this computer, so they're skipped. */
  inVm: boolean;
};

const writeHooks = async (directory: string, script: string) => {
  await mkdir(directory, { recursive: true });
  await Promise.all(
    HOOKS.map(async (name) => {
      const path = join(directory, name);

      if ((await readFile(path, 'utf8').catch(() => undefined)) === script) return;

      await writeFileAtomic(path, script, 0o755);
    }),
  );
};

export const installPushHook = async (worktree: string, { passes, inVm }: HookOptions) => {
  const git = hookGit(worktree);

  const directory = join(dirname(passes), PUSH_HOOKS);

  await writeHooks(join(directory, VISOR_HOOKS.passing), hookScript(passes, true));
  await writeHooks(join(directory, VISOR_HOOKS.skipping), hookScript(passes, false));
  await setHooksPath(git, join(directory, inVm ? VISOR_HOOKS.skipping : VISOR_HOOKS.passing));
  await (inVm ? skipProjectHooks : restoreProjectHooks)(git);
};

export const ownerPushPass = async (passes: string) => {
  const pass = new Bun.CryptoHasher('sha256')
    .update(crypto.getRandomValues(new Uint8Array(32)))
    .digest('hex');

  const file = join(passes, pass);

  await mkdir(passes, { recursive: true, mode: 0o700 });
  await writeFile(file, String(Math.floor(Date.now() / 1000) + PASS_SECONDS), { mode: 0o600 });

  return { env: { [OWNER_PUSH]: pass }, release: () => rm(file, { force: true }) };
};

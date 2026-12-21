import { chmod, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { SKIPPED } from '@visor/shared/build/skipped';
import { objectKeys } from '@visor/shared/object-keys';

import { NEAR_FLOOR } from '../check/check-output';
import { git } from '../repo';

const MARKER = 'Installed by tooling/git-hooks.ts';

// oxlint-disable-next-line visor/comments -- Git GUIs run hooks without the login shell's PATH
// A Git GUI may run hooks without the shell's PATH, so it falls back to where Bun installs itself.
const gate = (before: string) => `#!/bin/sh
# ${MARKER} on bun install.
set -e
root="$(git rev-parse --show-toplevel)"
bun="$(command -v bun || echo "$HOME/.bun/bin/bun")"
cd "$root"
${before}log="$(mktemp)"
trap 'rm -f "$log"' EXIT
if ! "$bun" run check >"$log" 2>&1; then
  cat "$log"
  exit 1
fi
# What it skipped on this machine, and a health score close to its floor, still show.
grep -E '${SKIPPED}|${NEAR_FLOOR}' "$log" || true
`;

const HOOKS = {
  'pre-commit':
    gate(`# Every worktree shares these hooks, so each step runs a package script that the committing
# branch resolves to its own paths, and a branch without that script skips the step.
"$bun" run --silent --if-present format:spacing:staged
"$bun" fmt --staged
"$bun" run --silent --if-present swift:format --staged
# The check builds and tests no Kotlin, so a change to the frame's Android app says what to run.
if git diff --cached --name-only | grep -q '^apps/frame/android/'; then
  echo "The frame's Android app changed: bun run check doesn't build it. Run bun run frame:test:kotlin, which needs a JDK and the Android SDK."
fi
`),
  // oxlint-disable-next-line visor/comments -- Git runs pre-merge-commit, not pre-commit, for a clean merge
  // Git runs this, not pre-commit, for a merge that commits by itself, so the merged result is
  // checked like any other commit. A merge stopped on conflicts ends with git commit, which runs
  // pre-commit instead, and a fast-forward makes no commit at all.
  'pre-merge-commit': gate(''),
} as const;

type HookName = keyof typeof HOOKS;

export const installGitHooks = async (cwd: string) => {
  const found = git(cwd, ['rev-parse', '--git-path', 'hooks']);

  // oxlint-disable-next-line visor/comments -- bun install runs prepare outside a Git checkout too
  // A packaged app or a copy without .git has nothing to hook.
  if (found === undefined) return 'skipped';

  const directory = resolve(cwd, found.trim());
  const results: Partial<Record<HookName, 'installed' | 'current' | 'kept'>> = {};

  for (const name of objectKeys(HOOKS)) {
    const path = join(directory, name);

    const existing = await Bun.file(path)
      .text()
      .catch(() => undefined);

    if (existing !== undefined && !existing.includes(MARKER)) {
      results[name] = 'kept';
      continue;
    }

    // oxlint-disable-next-line visor/comments -- devvm locks the hooks of a folder a VM shares
    // Writing to a locked hook fails, even with the same text.
    if (existing === HOOKS[name]) {
      results[name] = 'current';
      continue;
    }

    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, HOOKS[name]);
    await chmod(path, 0o755);
    results[name] = 'installed';
  }

  return results;
};

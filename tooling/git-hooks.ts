import { chmod, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { NEAR_FLOOR, SKIPPED } from './check-output';
import { git } from './repo';

const MARKER = 'Installed by tooling/git-hooks.ts';

// Before the apps/ move the installer lived in src/build, and checkouts still carry its hook.
const MARKERS = [MARKER, 'Installed by src/build/git-hooks.ts'];

// A Git GUI may run hooks without the shell's PATH, so it falls back to where Bun installs itself.
// The whole of `bun run check` runs on the working tree, quiet when it passes and with its report
// when it fails.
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

/** The hooks Visor installs, by name. */
export const HOOKS = {
  // Bun formats and restages the staged files before the check. Spacing first, then Bun's
  // formatter, the order AGENTS.md gives, then swift-format for the iPhone app; each restages what
  // it fixes.
  'pre-commit': gate(`"$bun" tooling/statement-spacing.ts --staged
"$bun" fmt --staged
# Other worktrees share these hooks, and a branch from before the iPhone app has no Swift checks.
if [ -f tooling/swift.ts ]; then "$bun" tooling/swift.ts format --staged; fi
# The check builds and tests no Kotlin, so a change to the frame's Android app says what to run.
if git diff --cached --name-only | grep -q '^apps/frame/android/'; then
  echo "The frame's Android app changed: bun run check doesn't build it. Run bun run frame:test:kotlin, which needs a JDK and the Android SDK."
fi
`),
  // Git runs this, not pre-commit, for a merge that commits by itself, so the merged result is
  // checked like any other commit. A merge stopped on conflicts ends with git commit, which runs
  // pre-commit instead, and a fast-forward makes no commit at all.
  'pre-merge-commit': gate(''),
} as const;

type HookName = keyof typeof HOOKS;

/** Writes Visor's hooks for the checkout at `cwd`; a hook someone wrote by hand stays. */
export const installGitHooks = async (cwd: string) => {
  const found = git(cwd, ['rev-parse', '--git-path', 'hooks']);

  // A packaged app or a copy without .git has nothing to hook.
  if (found === undefined) return 'skipped';

  const folder = resolve(cwd, found.trim());
  const results: Partial<Record<HookName, 'installed' | 'kept'>> = {};

  for (const [name, hook] of Object.entries(HOOKS) as [HookName, string][]) {
    const path = join(folder, name);

    const existing = await Bun.file(path)
      .text()
      .catch(() => undefined);

    if (existing !== undefined && !MARKERS.some((marker) => existing.includes(marker))) {
      results[name] = 'kept';
      continue;
    }

    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, hook);
    await chmod(path, 0o755);
    results[name] = 'installed';
  }

  return results;
};

if (import.meta.main) {
  const results = await installGitHooks(process.cwd());

  if (results !== 'skipped')
    for (const [name, result] of Object.entries(results))
      if (result === 'kept')
        console.warn(`Kept an existing ${name} hook; Visor's checks are not installed there.`);
}

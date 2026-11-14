import { chmod, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const MARKER = 'Installed by tooling/git-hooks.ts';

// Before the apps/ move the installer lived in src/build, and checkouts still carry its hook.
const MARKERS = [MARKER, 'Installed by src/build/git-hooks.ts'];

// Bun formats and restages the staged files before checking them. A Git GUI may run hooks without
// the shell's PATH, so it falls back to where Bun installs itself.
const HOOK = `#!/bin/sh
# ${MARKER} on bun install.
set -e
root="$(git rev-parse --show-toplevel)"
bun="$(command -v bun || echo "$HOME/.bun/bin/bun")"
# Spacing first, then Bun's formatter, the order AGENTS.md gives; both restage what they fix.
"$bun" "$root/tooling/statement-spacing.ts" --staged
"$bun" fmt --staged
# Quiet when it passes; everything the checks printed when one fails.
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
if ! "$bun" run check:staged >"$log" 2>&1; then
  cat "$log"
  exit 1
fi
`;

/** Writes the pre-commit hook for the checkout at `cwd`; a hook someone wrote by hand stays. */
export const installGitHooks = async (cwd: string) => {
  const found = Bun.spawnSync(['git', 'rev-parse', '--git-path', 'hooks'], {
    cwd,
    env: process.env,
  });

  // A packaged app or a copy without .git has nothing to hook.
  if (found.exitCode !== 0) return 'skipped';

  const path = join(resolve(cwd, found.stdout.toString().trim()), 'pre-commit');

  const existing = await Bun.file(path)
    .text()
    .catch(() => undefined);

  if (existing !== undefined && !MARKERS.some((marker) => existing.includes(marker))) return 'kept';

  await mkdir(dirname(path), { recursive: true });
  await Bun.write(path, HOOK);
  await chmod(path, 0o755);

  return 'installed';
};

if (import.meta.main) {
  const result = await installGitHooks(process.cwd());

  if (result === 'kept')
    console.warn("Kept an existing pre-commit hook; Visor's staged checks are not installed.");
}

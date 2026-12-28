import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissing } from '../fs-errors';

type RunGit = (args: string[]) => Promise<string>;

export const PUSH_HOOKS = 'visor-hooks';

const HOOKS_PATH = 'core.hooksPath';
const NO_HOOKS = '/dev/null';

const PASS_ON_START = '\nown=';

export const PASS_ON = `${PASS_ON_START}$(git config --type=path --show-scope --get-all core.hooksPath 2>/dev/null | grep -v '^worktree' | tail -n 1 | cut -f 2-)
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

type Setting = { scope: string; name: string; value: string };

const readSettings = async (git: RunGit): Promise<Setting[]> => {
  const fields = (await git(['config', '--null', '--show-scope', '--list'])).split('\0');

  return fields.flatMap((scope, index) => {
    if (index % 2) return [];

    const [name = '', ...value] = (fields[index + 1] ?? '').split('\n');

    return [{ scope, name, value: value.join('\n') }];
  });
};

const inWorktree = (settings: readonly Setting[], name: string) =>
  settings.findLast((each) => each.scope === 'worktree' && each.name === name)?.value;

const hooksPathIn = (settings: readonly Setting[]) =>
  inWorktree(settings, HOOKS_PATH.toLowerCase());

// oxlint-disable-next-line visor/comments -- Git reads this setting from the repository's own config alone, and exits 1 without one
const hasWorktreeConfig = (git: RunGit) =>
  git(['config', '--local', '--type=bool', '--get', 'extensions.worktreeConfig']).then(
    (value) => value.trim() === 'true',
    () => false,
  );

// oxlint-disable-next-line visor/comments -- devvm can lock the repository's config, which refuses even the same value
export const setHooksPath = async (git: RunGit, path: string) => {
  if (hooksPathIn(await readSettings(git)) === path) return;

  if (!(await hasWorktreeConfig(git))) await git(['config', 'extensions.worktreeConfig', 'true']);

  await git(['config', '--worktree', HOOKS_PATH, path]);
};

const visorHooksIn = async (git: RunGit) => {
  const directory = join((await git(['rev-parse', '--absolute-git-dir'])).trim(), PUSH_HOOKS);

  const names = await readdir(directory).catch((error: unknown) => {
    if (isMissing(error)) return [];

    throw error;
  });

  return { directory, names };
};

const rewriteHooks = async (directory: string, names: readonly string[], end: string) => {
  for (const name of names) {
    const path = join(directory, name);
    const script = await readFile(path, 'utf8');
    const [checks = ''] = script.split(PASS_ON_START, 1);

    if (script !== checks + end) await writeFile(path, checks + end);
  }
};

// oxlint-disable-next-line visor/comments -- Git also runs hooks that its config names, whatever the hooks path
/**
 * Keeps Git in a worktree that shares its folder with a VM from running any hook of the project or
 * the owner, because code in the VM can change what they run. Visor's own hooks stay for their
 * checks and no longer pass on to the project's. They are in the worktree's Git directory, which only
 * a VM made on a folder that holds the repository itself can write to.
 */
export const skipProjectHooks = async (git: RunGit) => {
  const { directory, names } = await visorHooksIn(git);

  await rewriteHooks(directory, names, '');
  await setHooksPath(git, names.length ? directory : NO_HOOKS);

  const settings = await readSettings(git);
  const configured = settings.flatMap(({ name }) => /^hook\.(.+)\.command$/s.exec(name)?.[1] ?? []);

  for (const hook of new Set(configured)) {
    const enabled = `hook.${hook}.enabled`;

    if (inWorktree(settings, enabled) === 'false') continue;

    // oxlint-disable-next-line react-doctor/async-await-in-loop -- Git locks its config for each change.
    await git(['config', '--worktree', enabled, 'false']);
  }
};

export const restoreProjectHooks = async (git: RunGit) => {
  const [{ directory, names }, settings] = await Promise.all([
    visorHooksIn(git),
    readSettings(git),
  ]);

  await rewriteHooks(directory, names, PASS_ON);

  if (hooksPathIn(settings) === NO_HOOKS) {
    await git(['config', '--worktree', '--unset-all', HOOKS_PATH]);
  }

  for (const { scope, name, value } of settings) {
    if (scope === 'worktree' && value === 'false' && /^hook\..+\.enabled$/s.test(name)) {
      // oxlint-disable-next-line react-doctor/async-await-in-loop -- Git locks its config for each change.
      await git(['config', '--worktree', '--unset-all', name]);
    }
  }
};

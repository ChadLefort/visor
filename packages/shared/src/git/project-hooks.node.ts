import { basename, dirname, join } from 'node:path';

type RunGit = (args: string[]) => Promise<string>;

export const PUSH_HOOKS = 'visor-hooks';

const HOOKS_PATH = 'core.hooksPath';
const NO_HOOKS = '/dev/null';

export const WITHOUT_HOOKS = ['-c', `${HOOKS_PATH}=${NO_HOOKS}`] as const;

const SKIPPED = 'visor.skippedHook';

export const LOCKED_HINT =
  "If a VM's Git protection locks the repository, stop that VM, run `devvm git-protect off` in its folder and prepare again. Then run `devvm git-protect on` there.";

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

export const VISOR_HOOKS = { passing: 'passing', skipping: 'skipping' } as const;

const visorHooks = (path: string | undefined, kind: keyof typeof VISOR_HOOKS) =>
  path !== undefined && basename(dirname(path)) === PUSH_HOOKS
    ? join(dirname(path), VISOR_HOOKS[kind])
    : undefined;

// oxlint-disable-next-line visor/comments -- Git also runs hooks that its config names, whatever the hooks path
/**
 * Keeps Git in a worktree that shares its folder with a VM from running any hook of the project or
 * the owner, because code in the VM can change what they run. Visor's own hooks stay for their
 * checks: they are in the profile, once with the part that passes on to the project's and once without.
 */
export const skipProjectHooks = async (git: RunGit) => {
  const settings = await readSettings(git);

  await setHooksPath(git, visorHooks(hooksPathIn(settings), 'skipping') ?? NO_HOOKS);

  const configured = settings.flatMap(({ name }) => /^hook\.(.+)\.command$/s.exec(name)?.[1] ?? []);

  for (const hook of new Set(configured)) {
    const enabled = `hook.${hook}.enabled`;

    if (inWorktree(settings, enabled) === 'false') continue;

    // oxlint-disable-next-line react-doctor/async-await-in-loop -- Git locks its config for each change.
    await git(['config', '--worktree', '--add', SKIPPED, hook]);
    await git(['config', '--worktree', enabled, 'false']);
  }
};

export const restoreProjectHooks = async (git: RunGit) => {
  const settings = await readSettings(git);
  const path = hooksPathIn(settings);
  const own = visorHooks(path, 'passing');

  if (own) await setHooksPath(git, own);
  else if (path === NO_HOOKS) await git(['config', '--worktree', '--unset-all', HOOKS_PATH]);

  const skipped = settings.flatMap(({ scope, name, value }) =>
    scope === 'worktree' && name === SKIPPED.toLowerCase() ? [value] : [],
  );

  for (const hook of new Set(skipped)) {
    const enabled = `hook.${hook}.enabled`;

    if (inWorktree(settings, enabled) !== undefined) {
      // oxlint-disable-next-line react-doctor/async-await-in-loop -- Git locks its config for each change.
      await git(['config', '--worktree', '--unset-all', enabled]);
    }
  }

  if (skipped.length) await git(['config', '--worktree', '--unset-all', SKIPPED]);
};

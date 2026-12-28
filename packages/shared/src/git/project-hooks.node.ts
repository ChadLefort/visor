import { contains } from '../profile/paths.node';

type RunGit = (args: string[]) => Promise<string>;

const HOOKS_PATH = 'core.hooksPath';

const readSettings = async (git: RunGit) => {
  const fields = (await git(['config', '--null', '--show-scope', '--list'])).split('\0');

  return fields.flatMap((scope, index) => {
    if (index % 2) return [];

    const [name = '', ...value] = (fields[index + 1] ?? '').split('\n');

    return [{ scope, name, value: value.join('\n') }];
  });
};

export const setHooksPath = async (git: RunGit, path: string) => {
  const settings = await readSettings(git);
  const extension = settings.findLast(({ name }) => name === 'extensions.worktreeconfig');

  // oxlint-disable-next-line visor/comments -- devvm can lock the repository's config, which refuses even the same value
  if (extension?.value !== 'true') await git(['config', 'extensions.worktreeConfig', 'true']);

  await git(['config', '--worktree', HOOKS_PATH, path]);
};

// oxlint-disable-next-line visor/comments -- Git also runs hooks that its config names, whatever the hooks path
/**
 * Keeps Git in a worktree that shares its folder with a VM from running any hook of the project or
 * the owner, because code in the VM can change what they run. Visor's own hooks, in the worktree's
 * Git directory, stay: the VM can't reach them there.
 */
export const skipProjectHooks = async (git: RunGit) => {
  const settings = await readSettings(git);
  const directory = (await git(['rev-parse', '--absolute-git-dir'])).trim();

  const current = settings.findLast(
    ({ scope, name }) => scope === 'worktree' && name === HOOKS_PATH.toLowerCase(),
  )?.value;

  if (!current || !contains(directory, current)) await setHooksPath(git, '/dev/null');

  const configured = settings.flatMap(({ name }) => /^hook\.(.+)\.command$/s.exec(name)?.[1] ?? []);

  for (const hook of new Set(configured)) {
    // oxlint-disable-next-line react-doctor/async-await-in-loop -- Git locks its config for each change.
    await git(['config', '--worktree', `hook.${hook}.enabled`, 'false']);
  }
};

export const DEFAULT_BRANCHES: ReadonlySet<string> = new Set(['main', 'master']);

type AskGit = (args: readonly string[]) => Promise<string | undefined>;

const REMOTE = 'refs/remotes/origin/';

export const findDefaultBranch = async (ask: AskGit) => {
  const remote = await ask(['symbolic-ref', '--quiet', `${REMOTE}HEAD`]);

  if (remote) {
    const ref = remote.trim();

    return { ref, name: ref.replace(REMOTE, '') };
  }

  for (const name of DEFAULT_BRANCHES) {
    const ref = `refs/heads/${name}`;

    if (await ask(['rev-parse', '--verify', '--quiet', ref])) return { ref, name };
  }

  return undefined;
};

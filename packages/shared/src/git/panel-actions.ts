import { shortCommit } from './commit-ids';
import type { GitAction, GitStatus } from './git';
import { branchRemote } from './remotes';

export const checkoutName = ({ branch, head }: GitStatus) =>
  branch ?? `Detached at ${head ? shortCommit(head) : 'nothing'}`;

export const NO_UPSTREAM = 'This branch has no upstream yet. Push sets one.';

export const panelActions = (status: GitStatus) => {
  const { branch, upstream, defaultBranch, main, unstaged } = status;
  const remote = branchRemote(status);
  const rebases = defaultBranch && branch !== defaultBranch ? defaultBranch : undefined;

  return {
    pull: upstream ? ({ kind: 'pull' } satisfies GitAction) : undefined,
    push:
      branch && remote
        ? ({ kind: 'push', branch, remote, force: false } satisfies GitAction)
        : undefined,
    rebase: rebases
      ? {
          label: `Rebase onto ${rebases}`,
          action:
            main?.behind === 0
              ? undefined
              : ({ kind: 'rebase', onto: rebases } satisfies GitAction),
        }
      : undefined,
    discard: unstaged.length
      ? ({
          kind: 'discard',
          selection: { paths: unstaged.map(({ path }) => path) },
        } satisfies GitAction)
      : undefined,
  };
};

import type { Move } from '@visor/cli-shared/navigation/moves';
import { commitScope } from '@visor/shared/git/diff-scopes';

import type { ChatState } from '../screen/store';
import type { Git } from './useGit';

export type GitMove = Move & { id: string };

export const MORE_COMMITS = 'more-commits';

export const compareCommit = (git: Git, state: ChatState, id: string) => {
  git.setScope(commitScope(id));
  state.showTab('changes');
};

export const commitMoves = (git: Git, state: ChatState, id?: string): GitMove[] => {
  const commit = id === MORE_COMMITS ? undefined : id;

  return [
    ...(commit
      ? [
          {
            id: 'commit-actions',
            key: 'r',
            label: 'Actions',
            run: () => state.open('commit-menu', commit),
          },
        ]
      : []),
    { id: 'find-commit', key: '/', label: 'Find', run: () => state.open('find-commit') },
    ...(commit
      ? [
          {
            id: 'compare-commit',
            key: 'v',
            label: 'Compare with working tree',
            run: () => compareCommit(git, state, commit),
          },
        ]
      : []),
  ];
};

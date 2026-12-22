import { commitScope } from '@visor/shared/git/diff-scopes';

import type { Git } from '../git/useGit';
import type { Move } from '../keys/moves';
import type { ChatState } from '../screen/store';

export const MORE_COMMITS = 'more-commits';

export const compareCommit = (git: Git, state: ChatState, id: string) => {
  git.setScope(commitScope(id));
  state.showTab('changes');
};

export const commitMoves = (git: Git, state: ChatState, id?: string): Move[] => {
  const commit = id === MORE_COMMITS ? undefined : id;

  return [
    ...(commit
      ? [{ key: 'r', label: 'Actions', run: () => state.open('commit-menu', commit) }]
      : []),
    { key: '/', label: 'Find', run: () => state.open('find-commit') },
    ...(commit
      ? [
          {
            key: 'v',
            label: 'Compare with working tree',
            run: () => compareCommit(git, state, commit),
          },
        ]
      : []),
  ];
};

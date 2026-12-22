import { commitScope, DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import type { GitAction } from '@visor/shared/git/git';

import type { ChatState, ChatStore } from '../screen/store';
import type { Hint } from '../window/Hints';
import { chosenFile, fileBeside, stageLabel } from './changed-files';
import type { ChangedFile } from './changed-files';
import type { Git } from './useGit';

export const branchMoves = (git: Git, store: ChatStore): Hint[] => {
  const { offers, write, run, status } = git;

  if (!status || !offers) return [];

  const { push, pull } = offers;
  const ahead = status.upstream?.ahead;

  return [
    ...(write ? [{ key: 'c', label: 'Commit', run: write }] : []),
    { key: 'm', label: 'More', run: () => store.getState().open('git-menu') },
    ...(push ? [{ key: 'P', label: ahead ? `Push ${ahead}` : 'Push', run: () => run(push) }] : []),
    ...(pull ? [{ key: 'p', label: 'Pull', run: () => run(pull) }] : []),
  ];
};

export const operationMoves = ({ status, run, ask }: Git): Hint[] => {
  if (!status?.operation) return [];

  return [
    status.operation.conflicts.length
      ? { key: 'V', label: 'Ask Visor to resolve', run: () => ask({ intent: 'resolve' }) }
      : { key: 'C', label: 'Continue', run: () => run({ kind: 'continue' }) },
    { key: 'A', label: 'Abort', run: () => run({ kind: 'abort' }) },
  ];
};

export const toggleStaged = ({ status, run }: Git, state: ChatState, chosen: ChangedFile) => {
  const next = status && fileBeside(status, chosen);

  run({
    kind: chosen.side === 'unstaged' ? 'stage' : 'unstage',
    selection: { paths: [chosen.file.path] },
  });

  if (next) state.select('details', next.id);
};

export const stageAll = (git: Git, side: ChangedFile['side']) => {
  const paths = git.status?.[side].map(({ path }) => path) ?? [];
  const kind = side === 'unstaged' ? 'stage' : 'unstage';

  return {
    label: side === 'unstaged' ? 'Stage all' : 'Unstage all',
    run: () => git.run({ kind, selection: { paths } } satisfies GitAction),
  };
};

export const stagingMoves = (git: Git, state: ChatState, id?: string): Hint[] => {
  const chosen = git.scope === DEFAULT_SCOPE && git.status && chosenFile(git.status, id);

  if (!chosen) return [];

  const { side, file } = chosen;

  return [
    { key: 's', label: stageLabel(chosen), run: () => toggleStaged(git, state, chosen) },
    { key: 'a', ...stageAll(git, side) },
    ...(side === 'unstaged'
      ? [
          {
            key: 'x',
            label: 'Discard',
            run: () => git.run({ kind: 'discard', selection: { paths: [file.path] } }),
          },
        ]
      : []),
  ];
};

const undoMove = ({ undoLast }: Git): Hint[] =>
  undoLast ? [{ key: 'u', label: 'Undo', run: undoLast }] : [];

export const tabMoves = (git: Git, state: ChatState, id?: string): Hint[] => {
  if (!git.checkout || state.tab === 'details') return [];

  if (state.tab === 'changes') {
    return [
      ...stagingMoves(git, state, id),
      { key: 'v', label: 'Compare', run: () => state.open('compare') },
      ...undoMove(git),
    ];
  }

  return [
    {
      key: 'v',
      label: 'Compare with working tree',
      run: id
        ? () => {
            git.setScope(commitScope(id));
            state.showTab('changes');
          }
        : undefined,
    },
    ...undoMove(git),
  ];
};

export const panelMoves = (git: Git, store: ChatStore, id?: string): Hint[] => {
  const state = store.getState();

  return [
    ...branchMoves(git, store),
    ...(state.tab === 'changes' ? operationMoves(git) : []),
    ...tabMoves(git, state, id),
  ];
};

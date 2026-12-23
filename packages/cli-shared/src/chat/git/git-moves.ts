import { withoutHints } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { fileCount, pathsOffers } from '@visor/shared/git/change-offers';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';

import type { ChatState } from '../screen/store';
import { chosenFile, fileBeside, stageLabel } from './changed-files';
import type { ChangedFile } from './changed-files';
import { commitMoves } from './commit-moves';
import type { GitMove } from './commit-moves';
import type { Git } from './useGit';

export const branchMoves = (git: Git, state: ChatState): GitMove[] => {
  const { offers, write, run, status } = git;

  if (!status || !offers) return [];

  const { push, pull } = offers;
  const ahead = status.upstream?.ahead;

  return [
    ...(write ? [{ id: 'commit', key: 'c', label: 'Commit', run: write }] : []),
    { id: 'more', key: 'm', label: 'More', run: () => state.open('git-menu') },
    ...(push
      ? [{ id: 'push', key: 'P', label: ahead ? `Push ${ahead}` : 'Push', run: () => run(push) }]
      : []),
    ...(pull ? [{ id: 'pull', key: 'p', label: 'Pull', run: () => run(pull) }] : []),
  ];
};

export const operationMoves = ({ status, run, ask }: Git): GitMove[] => {
  if (!status?.operation) return [];

  return [
    status.operation.conflicts.length
      ? {
          id: 'resolve',
          key: 'V',
          label: 'Ask Visor to resolve',
          run: () => ask({ intent: 'resolve' }),
        }
      : { id: 'continue', key: 'C', label: 'Continue', run: () => run({ kind: 'continue' }) },
    { id: 'abort', key: 'A', label: 'Abort', run: () => run({ kind: 'abort' }) },
  ];
};

export const toggleStaged = ({ status, run }: Git, state: ChatState, chosen: ChangedFile) => {
  const next = status && fileBeside(status, chosen);

  run(pathsOffers(chosen.side, [chosen.file.path]).stage.action);

  if (next) state.select('details', next.id);
};

export const stageAll = (git: Git, side: ChangedFile['side']) => {
  const paths = git.status?.[side].map(({ path }) => path) ?? [];
  const { label, action } = pathsOffers(side, paths, 'all').stage;

  return { label, run: () => git.run(action) };
};

export const offerMoves = (
  { run }: Git,
  { stage, discard }: ReturnType<typeof pathsOffers>,
  stageKey = 's',
): GitMove[] => [
  { id: 'stage', key: stageKey, label: stage.label, run: () => run(stage.action) },
  ...(discard
    ? [{ id: 'discard', key: 'x', label: discard.label, run: () => run(discard.action) }]
    : []),
];

const fileMoves = (git: Git, state: ChatState, chosen: ChangedFile): GitMove[] => {
  const { side, file } = chosen;
  const { path, change } = file;
  const conflicted = change === 'conflicted';

  return [
    {
      id: 'stage',
      key: 's',
      label: stageLabel(chosen),
      run: () => toggleStaged(git, state, chosen),
    },
    { id: 'stage-all', key: 'a', ...stageAll(git, side) },
    ...(side === 'unstaged'
      ? [
          {
            id: 'discard',
            key: 'x',
            label: 'Discard',
            run: () => git.run({ kind: 'discard', selection: { paths: [path] } }),
          },
        ]
      : []),
    ...(conflicted
      ? []
      : [
          {
            id: 'hunks',
            key: 'S',
            label: 'Hunks',
            run: () => state.openDiff({ scope: DEFAULT_SCOPE, path, side }),
          },
        ]),
  ];
};

export const stagingMoves = (git: Git, state: ChatState, id?: string): GitMove[] => {
  const chosen = git.scope === DEFAULT_SCOPE && git.status && chosenFile(git.status, id);

  if (!chosen) return [];

  const { picks } = git;

  return [
    ...(picks
      ? [
          ...offerMoves(git, pathsOffers(picks.side, picks.paths, fileCount(picks.paths.length))),
          { id: 'clear', key: 'esc', label: 'Clear', run: git.clearPicks },
        ]
      : fileMoves(git, state, chosen)),
    {
      id: 'select',
      key: 't',
      label: git.isPicked(chosen) ? 'Unselect' : 'Select',
      run: () => git.pick(chosen),
    },
  ];
};

const undoMove = ({ undoLast }: Git): GitMove[] =>
  undoLast ? [{ id: 'undo', key: 'u', label: 'Undo', run: undoLast }] : [];

export const tabMoves = (git: Git, state: ChatState, id?: string): GitMove[] => {
  if (!git.checkout || state.tab === 'details') return [];

  if (state.tab === 'changes') {
    return [
      ...undoMove(git),
      ...stagingMoves(git, state, id),
      { id: 'compare', key: 'v', label: 'Compare', run: () => state.open('compare') },
    ];
  }

  return [...undoMove(git), ...commitMoves(git, state, id)];
};

export const panelMoves = (git: Git, state: ChatState, id?: string): PaneMove[] => [
  ...withoutHints(branchMoves(git, state)),
  ...(state.tab === 'changes' ? withoutHints(operationMoves(git)) : []),
  ...tabMoves(git, state, id),
];

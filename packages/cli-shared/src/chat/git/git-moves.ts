import { fileCount, pathsOffers } from '@visor/shared/git/change-offers';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';

import { commitMoves } from '../history/commit-moves';
import { withoutHints } from '../keys/moves';
import type { Move, PaneMove } from '../keys/moves';
import type { ChatState } from '../screen/store';
import { chosenFile, fileBeside, stageLabel } from './changed-files';
import type { ChangedFile } from './changed-files';
import type { Git } from './useGit';

export const branchMoves = (git: Git, state: ChatState): Move[] => {
  const { offers, write, run, status } = git;

  if (!status || !offers) return [];

  const { push, pull } = offers;
  const ahead = status.upstream?.ahead;

  return [
    ...(write ? [{ key: 'c', label: 'Commit', run: write }] : []),
    { key: 'm', label: 'More', run: () => state.open('git-menu') },
    ...(push ? [{ key: 'P', label: ahead ? `Push ${ahead}` : 'Push', run: () => run(push) }] : []),
    ...(pull ? [{ key: 'p', label: 'Pull', run: () => run(pull) }] : []),
  ];
};

export const operationMoves = ({ status, run, ask }: Git): Move[] => {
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
): Move[] => [
  { key: stageKey, label: stage.label, run: () => run(stage.action) },
  ...(discard ? [{ key: 'x', label: discard.label, run: () => run(discard.action) }] : []),
];

const fileMoves = (git: Git, state: ChatState, chosen: ChangedFile): Move[] => {
  const { side, file } = chosen;
  const { path, change } = file;
  const conflicted = change === 'conflicted';

  return [
    { key: 's', label: stageLabel(chosen), run: () => toggleStaged(git, state, chosen) },
    { key: 'a', ...stageAll(git, side) },
    ...(side === 'unstaged'
      ? [
          {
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
            key: 'S',
            label: 'Hunks',
            run: () => state.openDiff({ scope: DEFAULT_SCOPE, path, side }),
          },
        ]),
  ];
};

export const stagingMoves = (git: Git, state: ChatState, id?: string): Move[] => {
  const chosen = git.scope === DEFAULT_SCOPE && git.status && chosenFile(git.status, id);

  if (!chosen) return [];

  const { picks } = git;

  return [
    ...(picks
      ? [
          ...offerMoves(git, pathsOffers(picks.side, picks.paths, fileCount(picks.paths.length))),
          { key: 'esc', label: 'Clear', run: git.clearPicks },
        ]
      : fileMoves(git, state, chosen)),
    { key: 't', label: git.isPicked(chosen) ? 'Unselect' : 'Select', run: () => git.pick(chosen) },
  ];
};

const undoMove = ({ undoLast }: Git): Move[] =>
  undoLast ? [{ key: 'u', label: 'Undo', run: undoLast }] : [];

export const tabMoves = (git: Git, state: ChatState, id?: string): Move[] => {
  if (!git.checkout || state.tab === 'details') return [];

  if (state.tab === 'changes') {
    return [
      ...undoMove(git),
      ...stagingMoves(git, state, id),
      { key: 'v', label: 'Compare', run: () => state.open('compare') },
    ];
  }

  return [...undoMove(git), ...commitMoves(git, state, id)];
};

export const panelMoves = (git: Git, state: ChatState, id?: string): PaneMove[] => [
  ...withoutHints(branchMoves(git, state)),
  ...(state.tab === 'changes' ? withoutHints(operationMoves(git)) : []),
  ...tabMoves(git, state, id),
];

import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import type { GitDistance, GitStatus } from '@visor/shared/git/git';
import { checkoutName, NO_UPSTREAM } from '@visor/shared/git/panel-actions';

import { useChat } from '../screen/store';
import { chosenFile } from './changed-files';
import type { GitMove } from './commit-moves';
import { branchMoves, operationMoves, stagingMoves, tabMoves } from './git-moves';
import { useBringBack } from './useBringBack';
import type { Git } from './useGit';

const distance = ({ name, ahead, behind }: GitDistance) => `${name} ↑${ahead} ↓${behind}`;

const standing = ({ upstream, main }: GitStatus) =>
  [upstream, main]
    .filter((each) => each !== null)
    .map(distance)
    .concat(upstream ? [] : NO_UPSTREAM)
    .join('\n');

const FILE_LABELS: Record<string, (label: string, path: string) => string> = {
  stage: (label, path) => `${label} ${path}`,
  discard: (_label, path) => `Discard changes to ${path}`,
};

const fileItems = (git: Git, moves: readonly GitMove[], id?: string): PickerItem[] => {
  const chosen = git.status && chosenFile(git.status, id);

  if (!chosen || !moves.length) return [];

  if (git.picks) return [...moves];

  const { path } = chosen.file;

  return moves.map((item) => ({
    ...item,
    label: FILE_LABELS[item.id]?.(item.label, path) ?? item.label,
  }));
};

const branchItems = ({ offers, run, ask, write }: Git): PickerItem[] => {
  const { rebase, discard } = offers ?? {};
  const rebasing = rebase?.action;

  return [
    ...(write
      ? [{ id: 'ask', label: 'Ask Visor to commit', run: () => ask({ intent: 'commit' }) }]
      : []),
    ...(rebasing ? [{ id: 'rebase', label: rebase.label, run: () => run(rebasing) }] : []),
    ...(discard
      ? [{ id: 'discard-all', label: 'Discard all changes', run: () => run(discard) }]
      : []),
  ];
};

export const GitMenu = ({ git }: { git: Git }) => {
  const state = useChat((current) => current);
  const copy = useCopy();
  const bringBack = useBringBack(git.ticket);
  const { status, scope } = git;

  if (!status) return null;

  const { tab } = state;
  const id = state.selected.details;
  const staging = tab === 'changes' && scope === DEFAULT_SCOPE ? stagingMoves(git, state, id) : [];
  const staged = new Set(staging.map((move) => move.id));
  const path = staging.length ? chosenFile(status, id)?.file.path : undefined;

  return (
    <Picker
      title={checkoutName(status)}
      note={standing(status)}
      wide
      searchable={false}
      empty=""
      items={[
        ...branchMoves(git, state).filter((move) => move.id !== 'more'),
        ...operationMoves(git),
        ...branchItems(git),
        ...(bringBack
          ? [{ id: 'bring-back', label: 'Bring commits back from the VM', run: bringBack }]
          : []),
        ...fileItems(git, staging, id),
        ...(path ? [{ id: 'copy', label: 'Copy path', run: () => copy(path) }] : []),
        ...tabMoves(git, state, id).filter((move) => !staged.has(move.id)),
        { id: 'model', label: 'Commit message model', run: () => state.open('commit-model') },
      ]}
    />
  );
};

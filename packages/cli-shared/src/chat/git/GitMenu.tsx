import { useCopy } from '@visor/cli-shared/hooks/useCopy';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import type { GitDistance, GitStatus } from '@visor/shared/git/git';
import { checkoutName, NO_UPSTREAM } from '@visor/shared/git/panel-actions';

import { Picker } from '../palette/Picker';
import type { PickerItem } from '../palette/Picker';
import { useChat, useChatStore } from '../screen/store';
import type { Hint } from '../window/Hints';
import { chosenFile } from './changed-files';
import { branchMoves, operationMoves, stagingMoves, tabMoves } from './git-moves';
import type { Git } from './useGit';

const distance = ({ name, ahead, behind }: GitDistance) => `${name} ↑${ahead} ↓${behind}`;

const standing = ({ upstream, main }: GitStatus) =>
  [upstream, main]
    .filter((each) => each !== null)
    .map(distance)
    .concat(upstream ? [] : NO_UPSTREAM)
    .join('\n');

const asItems = (moves: readonly Hint[]): PickerItem[] =>
  moves.flatMap(({ key, label, run }) => (run ? [{ id: key, key, label, run }] : []));

const FILE_LABELS: Record<string, (label: string, path: string) => string> = {
  s: (label, path) => `${label} ${path}`,
  x: (_label, path) => `Discard changes to ${path}`,
};

const fileItems = (git: Git, moves: readonly Hint[], id?: string) => {
  const chosen = git.status && chosenFile(git.status, id);

  if (!chosen || !moves.length) return [];

  if (git.picks) return asItems(moves);

  const { path } = chosen.file;

  return asItems(moves).map((item) => ({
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
    ...(discard ? [{ id: 'discard', label: 'Discard all changes', run: () => run(discard) }] : []),
  ];
};

export const GitMenu = ({ git }: { git: Git }) => {
  const store = useChatStore();
  const state = useChat((current) => current);
  const copy = useCopy();
  const { status, scope } = git;

  if (!status) return null;

  const { tab } = state;
  const id = state.selected.details;
  const staging = tab === 'changes' && scope === DEFAULT_SCOPE ? stagingMoves(git, state, id) : [];
  const staged = new Set(staging.map(({ key }) => key));
  const path = staging.length ? chosenFile(status, id)?.file.path : undefined;

  return (
    <Picker
      title={checkoutName(status)}
      note={standing(status)}
      wide
      searchable={false}
      empty=""
      items={[
        ...asItems(branchMoves(git, store).filter(({ key }) => key !== 'm')),
        ...asItems(operationMoves(git)),
        ...branchItems(git),
        ...fileItems(git, staging, id),
        ...(path ? [{ id: 'copy', label: 'Copy path', run: () => copy(path) }] : []),
        ...asItems(tabMoves(git, state, id).filter(({ key }) => !staged.has(key))),
        { id: 'model', label: 'Commit message model', run: () => state.open('commit-model') },
      ]}
    />
  );
};

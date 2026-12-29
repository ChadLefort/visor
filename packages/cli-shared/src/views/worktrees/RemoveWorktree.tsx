import { useQuery } from '@tanstack/react-query';
import type { RoutedWorktree } from '@visor/cli-shared/features/worktrees/overview';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import type { NoteLine } from '@visor/cli-shared/popup/PickerNote';

import { counted } from './words';

const COPY_LINE: NoteLine = {
  text: "Brings its VM's commits back first. Changes there that aren't committed keep it all as it is.",
  tone: 'secondary',
};

const changesLine = (count: number, ownCopy: boolean): NoteLine =>
  count
    ? {
        text: `${counted(count, 'file')} in it ${count === 1 ? "isn't" : "aren't"} committed, and would be lost.`,
        tone: 'warn',
      }
    : ownCopy
      ? COPY_LINE
      : { text: 'Everything in it is committed.', tone: 'secondary' };

type RemoveWorktreeProps = {
  worktree: RoutedWorktree;
  onRemove: (how: { force: boolean; withBranch: boolean }) => void;
};

export const RemoveWorktree = ({ worktree, onRemove }: RemoveWorktreeProps) => {
  const { name, path, branch, running, ownVm, ownCopy } = worktree;

  const {
    data: count,
    error,
    isFetching,
  } = useQuery({
    ...useWorktreeQueries().uncommitted(path),
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const force = Boolean(count);

  const removals: PickerItem[] = [
    {
      id: 'worktree',
      label: 'Remove it, keep its branch',
      key: 'y',
      run: () => onRemove({ force, withBranch: false }),
    },
    {
      id: 'branch',
      label: 'Remove it and its branch',
      detail: 'If merged',
      key: 'b',
      run: () => onRemove({ force, withBranch: true }),
    },
  ];

  const note: NoteLine[] = [
    isFetching || count === undefined
      ? { text: error?.message ?? 'Looking for files not committed...', tone: 'secondary' }
      : changesLine(count, ownCopy),
    ...(running.length
      ? [{ text: `Stops ${counted(running.length, 'service')} first.`, tone: 'secondary' as const }]
      : []),
    ...(ownVm ? [{ text: 'Deletes its VM too.', tone: 'secondary' as const }] : []),
  ];

  return (
    <Picker
      title={`Remove ${name}?`}
      about={branch === name ? undefined : branch}
      note={note}
      searchable={false}
      initial="cancel"
      items={[
        ...(isFetching ? [] : removals),
        { id: 'cancel', label: 'Cancel', key: 'n', run: () => {} },
      ]}
      empty=""
    />
  );
};

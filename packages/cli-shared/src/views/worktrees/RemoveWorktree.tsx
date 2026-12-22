import { useQuery } from '@tanstack/react-query';
import type { RoutedWorktree } from '@visor/cli-shared/features/worktrees/overview';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import type { NoteLine } from '@visor/cli-shared/popup/PickerNote';

import { counted } from './words';

const changesLine = (count: number): NoteLine =>
  count
    ? {
        text: `${counted(count, 'file')} in it ${count === 1 ? "isn't" : "aren't"} committed, and would be lost.`,
        tone: 'warn',
      }
    : { text: 'Everything in it is committed.', tone: 'secondary' };

type RemoveWorktreeProps = {
  worktree: RoutedWorktree;
  onRemove: (how: { force: boolean; withBranch: boolean }) => void;
  onRemoveContainer: () => void;
};

export const RemoveWorktree = (props: RemoveWorktreeProps) => {
  const { worktree, onRemove, onRemoveContainer } = props;
  const { name, path, branch, mode, running } = worktree;

  const { data: count, error } = useQuery({
    ...useWorktreeQueries().uncommitted(path),
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const force = Boolean(count);
  const known = count !== undefined || error !== null;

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

  const container: PickerItem = {
    id: 'container',
    label: 'Remove only its dev container',
    key: 'd',
    run: onRemoveContainer,
  };

  const note: NoteLine[] = [
    count === undefined
      ? { text: error?.message ?? 'Looking for files not committed...', tone: 'secondary' }
      : changesLine(count),
    ...(running.length
      ? [{ text: `Stops ${counted(running.length, 'service')} first.`, tone: 'secondary' as const }]
      : []),
    ...(mode === 'container'
      ? [
          {
            text: 'Its containers, network and data volumes go too, with any database in them.',
            tone: 'warn' as const,
          },
        ]
      : []),
  ];

  return (
    <Picker
      title={`Remove ${name}?`}
      about={branch === name ? undefined : branch}
      note={note}
      searchable={false}
      initial="cancel"
      items={[
        ...(known ? removals : []),
        ...(mode === 'container' ? [container] : []),
        { id: 'cancel', label: 'Cancel', key: 'n', run: () => {} },
      ]}
      empty=""
    />
  );
};

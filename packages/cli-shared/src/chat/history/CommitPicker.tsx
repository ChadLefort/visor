import { Picker } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import type { GitGraphRow } from '@visor/shared/git/git';
import { useEffect, useEffectEvent, useState } from 'react';

import type { Git } from '../git/useGit';
import { useCommits } from './useCommits';

const NEAR_END = 5;

const OLDER = 'older';

const useFoundCommits = (chat: string, git: Git, query: string) => {
  const { status } = git;
  const focus = status?.branch ?? undefined;
  const { rows, search, error, isPending, later } = useCommits({ chat, status, focus, query });
  const found = search?.matches ?? [];
  const unread = Boolean(query) && later.more && found.some(({ row }) => row >= rows.length);

  const readOn = useEffectEvent(() => {
    if (!later.loading && !later.error) later.show();
  });

  useEffect(() => {
    if (unread) readOn();
  }, [unread, rows.length]);

  const empty = () => {
    if (error) return error.message;

    return isPending || unread ? 'Reading commits...' : 'No commit matches.';
  };

  return {
    rows: query ? found.flatMap(({ row }): GitGraphRow[] => rows.slice(row, row + 1)) : rows,
    later: query ? undefined : later,
    empty: empty(),
  };
};

type CommitPickerProps = {
  title: string;
  chat: string;
  git: Git;
  onPick: (id: string) => void;
  onLeave: () => void;
};

export const CommitPicker = ({ title, chat, git, onPick, onLeave }: CommitPickerProps) => {
  const [text, setText] = useState('');
  const { rows, later, empty } = useFoundCommits(chat, git, text.trim());

  return (
    <Picker
      title={title}
      wide
      typing={{
        icon: icons.search,
        placeholder: 'Search by SHA, message or author',
        onText: setText,
      }}
      empty={empty}
      onLeave={onLeave}
      onReach={({ id }) => {
        const near = rows.slice(-NEAR_END).some((row) => row.id === id);

        if (near && later?.more && !later.loading) later.show();
      }}
      items={[
        ...rows.map(({ id, short, subject, author }) => ({
          id,
          label: subject,
          detail: `${author.name}  ${short}`,
          run: () => onPick(id),
        })),
        ...(later?.more
          ? [
              {
                id: OLDER,
                label: later.loading ? 'Reading commits...' : 'Older commits',
                run: later.show,
              },
            ]
          : []),
      ]}
    />
  );
};

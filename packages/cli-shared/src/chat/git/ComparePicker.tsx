import { commitScope, scopeLabels, scopeOptions } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { useState } from 'react';

import { useHistory } from '../details/workspace-diff';
import { Picker } from '../palette/Picker';
import { useChat } from '../screen/store';
import type { Git } from './useGit';

type CompareProps = { chat: string; turn: string; git: Git };

type CommitPickerProps = Omit<CompareProps, 'git'> & {
  onPick: (scope: DiffScope) => void;
  onLeave: () => void;
};

const CommitPicker = ({ chat, turn, onPick, onLeave }: CommitPickerProps) => {
  const { data, error, isPending } = useHistory(chat, turn);
  const empty = isPending ? 'Reading commits...' : 'No commits yet.';

  return (
    <Picker
      title="Compare against a commit"
      wide
      empty={error ? error.message : empty}
      onLeave={onLeave}
      items={(data?.rows ?? []).map(({ id, short, subject, author }) => ({
        id,
        label: subject,
        detail: `${author.name}  ${short}`,
        also: `${id} ${author.email}`,
        run: () => onPick(commitScope(id)),
      }))}
    />
  );
};

export const ComparePicker = ({ chat, turn, git }: CompareProps) => {
  const open = useChat((state) => state.open);
  const [picking, setPicking] = useState(false);
  const { scope, setScope } = git;

  const choose = (next: DiffScope) => {
    setScope(next);
    open();
  };

  if (picking) {
    return (
      <CommitPicker chat={chat} turn={turn} onPick={choose} onLeave={() => setPicking(false)} />
    );
  }

  return (
    <Picker
      title="Compare"
      searchable={false}
      initial={scope}
      empty=""
      onLeave={() => open()}
      items={[
        ...scopeOptions(scope).map((id) => ({
          id,
          label: scopeLabels(id).full,
          current: id === scope,
          run: () => choose(id),
        })),
        {
          id: 'pick-commit',
          label: 'Against a commit...',
          current: false,
          run: () => setPicking(true),
        },
      ]}
    />
  );
};

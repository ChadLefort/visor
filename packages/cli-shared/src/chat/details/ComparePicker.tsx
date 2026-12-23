import { Picker } from '@visor/cli-shared/popup/Picker';
import { commitScope, scopeLabels, scopeOptions } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { useState } from 'react';

import type { Git } from '../git/useGit';
import { CommitPicker } from '../history/CommitPicker';
import { useChat } from '../screen/store';

type CompareProps = { chat: string; git: Git };

export const ComparePicker = ({ chat, git }: CompareProps) => {
  const open = useChat((state) => state.open);
  const [picking, setPicking] = useState(false);
  const { scope, setScope } = git;

  const choose = (next: DiffScope) => {
    setScope(next);
    open();
  };

  if (picking) {
    return (
      <CommitPicker
        title="Compare against a commit"
        chat={chat}
        git={git}
        onPick={(id) => choose(commitScope(id))}
        onLeave={() => setPicking(false)}
      />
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

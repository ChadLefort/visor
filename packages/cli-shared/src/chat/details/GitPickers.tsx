import { commitScope } from '@visor/shared/git/diff-scopes';

import { CommitModelPicker } from '../git/CommitModelPicker';
import { GitConfirm } from '../git/GitConfirm';
import { GitMenu } from '../git/GitMenu';
import type { Git } from '../git/useGit';
import { CommitMenu } from '../history/CommitMenu';
import { CommitPicker } from '../history/CommitPicker';
import { useChat } from '../screen/store';
import { ComparePicker } from './ComparePicker';

type GitPickersProps = { chat: string; git: Git };

const FindCommit = ({ chat, git }: GitPickersProps) => {
  const open = useChat((state) => state.open);
  const openDiff = useChat((state) => state.openDiff);

  return (
    <CommitPicker
      title="Find a commit"
      searching
      chat={chat}
      git={git}
      onLeave={() => open()}
      onPick={(commit) => {
        open();
        openDiff({ scope: commitScope(commit), commit });
      }}
    />
  );
};

export const GitPickers = ({ chat, git }: GitPickersProps) => {
  const overlay = useChat((state) => state.overlay);

  if (overlay === 'git') return <GitConfirm git={git} />;

  if (overlay === 'git-menu') return <GitMenu git={git} />;

  if (overlay === 'compare') return <ComparePicker chat={chat} git={git} />;

  if (overlay === 'commit-menu') return <CommitMenu chat={chat} git={git} />;

  if (overlay === 'commit-model') return <CommitModelPicker />;

  return overlay === 'find-commit' ? <FindCommit chat={chat} git={git} /> : null;
};

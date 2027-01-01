import type { GitAction, GitStatus } from '@visor/shared/git/git';
import { panelActions } from '@visor/shared/git/panel-actions';
import { ArrowDown, ArrowUp, GitPullRequestArrow, Undo2 } from 'lucide-react';
import type { FC } from 'react';

import { MoreMenu } from '~/web/shared/MoreMenu';

type GitMenuProps = {
  status: GitStatus;
  run: (action: GitAction) => Promise<unknown>;
};

export const GitMenu: FC<GitMenuProps> = ({ status, run }) => {
  const { pull, push, rebase, discard } = panelActions(status);

  const offer = (action: GitAction | undefined) => ({
    isDisabled: !action,
    onAction: () => {
      if (action) void run(action);
    },
  });

  return (
    <MoreMenu
      label="More Git actions"
      title="Git actions"
      className="icon-button"
      sections={[
        [
          { id: 'pull', label: 'Pull', icon: ArrowDown, ...offer(pull) },
          { id: 'push', label: 'Push', icon: ArrowUp, ...offer(push) },
          rebase && {
            id: 'rebase',
            label: rebase.label,
            icon: GitPullRequestArrow,
            ...offer(rebase.action),
          },
        ],
        [
          {
            id: 'discard',
            label: 'Discard all changes',
            icon: Undo2,
            tone: 'danger',
            ...offer(discard),
          },
        ],
      ]}
    />
  );
};

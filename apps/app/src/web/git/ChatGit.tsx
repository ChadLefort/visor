import type { DiffScope } from '@visor/shared/types';
import { type FC, useState } from 'react';

import { DEFAULT_SCOPE } from '@/web/diff/scopes';

import { ChatGitTab, type ChatGitView } from './ChatGitPanel';
import type { GitPanelTab } from './GitPanel';
import { GitWindow } from './GitWindow';

type ChatGitProps = {
  ticketKey: string;
  tab: GitPanelTab;
  onTab: (tab: GitPanelTab) => void;
};

/**
 * One of a chat's Git tabs in the conversation's panel, opening the Git window on a diff, a commit
 * or a changed file.
 */
export const ChatGit: FC<ChatGitProps> = ({ ticketKey, tab, onTab }) => {
  const [scope, setScope] = useState<DiffScope>(DEFAULT_SCOPE);
  const [view, setView] = useState<ChatGitView>();

  return (
    <>
      <ChatGitTab
        ticketKey={ticketKey}
        scope={scope}
        onScope={setScope}
        tab={tab}
        onTab={onTab}
        onOpen={setView}
        showing={view}
      />
      {view && (
        <GitWindow
          ticketKey={ticketKey}
          isOpen
          view={view}
          onView={setView}
          onOpenChange={(open) => {
            if (!open) setView(undefined);
          }}
        />
      )}
    </>
  );
};

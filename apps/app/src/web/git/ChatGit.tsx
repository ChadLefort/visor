import { commitScope } from '@visor/shared/diff-scopes';
import { type DiffScope } from '@visor/shared/types';
import { FolderGit2 } from 'lucide-react';
import { type FC, useState } from 'react';

import { DEFAULT_SCOPE } from '@/web/diff/scopes';

import { ChatGitTab, type ChatGitView } from './ChatGitPanel';
import { CompareWithWorkingTree } from './compare-context';
import { GitEmpty } from './GitEmpty';
import type { GitPanelTab } from './GitPanel';
import { GitWindow } from './GitWindow';

type ChatGitProps = {
  ticketKey: string;
  /** Whether the conversation has a checkout yet; a ticket has none until Visor makes its worktree. */
  checkout: boolean;
  tab: GitPanelTab;
  onTab: (tab: GitPanelTab) => void;
};

/**
 * One of a chat's Git tabs in the conversation's panel, opening the Git window on a diff, a commit
 * or a changed file.
 */
export const ChatGit: FC<ChatGitProps> = ({ ticketKey, checkout, tab, onTab }) => {
  const [scope, setScope] = useState<DiffScope>(DEFAULT_SCOPE);
  const [view, setView] = useState<ChatGitView>();

  if (!checkout)
    return (
      <GitEmpty icon={FolderGit2} title="No checkout yet">
        <p>Its changes and history show here once Visor makes its worktree.</p>
      </GitEmpty>
    );

  return (
    <>
      <CompareWithWorkingTree
        value={(id) => {
          setScope(commitScope(id));
          onTab('changes');
        }}
      >
        <ChatGitTab
          ticketKey={ticketKey}
          scope={scope}
          onScope={setScope}
          tab={tab}
          onTab={onTab}
          onOpen={setView}
          showing={view}
        />
      </CompareWithWorkingTree>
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

import { commitScope } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { FolderGit2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { DEFAULT_SCOPE } from '~/web/diff/scopes';

import { ChatGitTab } from './ChatGitPanel';
import type { ChatGitView } from './ChatGitPanel';
import { CompareWithWorkingTree } from './compare-context';
import { GitEmpty } from './GitEmpty';
import type { GitPanelTab } from './GitPanel';
import { GitWindow } from './GitWindow';

type ChatGitProps = {
  ticketKey: string;
  checkout: boolean;
  tab: GitPanelTab;
  onTab: (tab: GitPanelTab) => void;
  draft?: string;
  onDraft?: (draft: string) => void;
};

export const ChatGit: FC<ChatGitProps> = ({ ticketKey, checkout, tab, onTab, draft, onDraft }) => {
  const [scope, setScope] = useState<DiffScope>(DEFAULT_SCOPE);
  const [view, setView] = useState<ChatGitView>();

  if (!checkout) {
    return (
      <GitEmpty icon={FolderGit2} title="No checkout yet">
        <p>Its changes and history show here once Visor makes its worktree.</p>
      </GitEmpty>
    );
  }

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
          draft={draft}
          onDraft={onDraft}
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

import type { DiffScope } from '@visor/shared/types';
import { type FC, useState } from 'react';
import { useStore } from 'zustand';

import { DEFAULT_SCOPE } from '@/web/diff/scopes';

import { chatGit, chatGitAsked } from './chat-git';
import { ChatGitPanel, type ChatGitView } from './ChatGitPanel';
import { GitWindow } from './GitWindow';

type ChatGitProps = {
  ticketKey: string;
  /** Room for a column beside the transcript; without it, Git takes the whole window. */
  column: boolean;
};

/**
 * A chat's Git beside its transcript, opening the Git window on a diff, a commit or a changed file.
 * Without room for the column, Git opens as the window itself.
 */
export const ChatGit: FC<ChatGitProps> = ({ ticketKey, column }) => {
  const [scope, setScope] = useState<DiffScope>(DEFAULT_SCOPE);
  const [tab, setTab] = useState<'changes' | 'history'>('changes');
  const [view, setView] = useState<ChatGitView>();
  const asked = useStore(chatGitAsked, (state) => state.asked) && !column;
  const shown = view ?? (asked ? { kind: 'diff', scope } : undefined);

  return (
    <>
      {column && (
        <div className="desktop-run-git">
          <ChatGitPanel
            ticketKey={ticketKey}
            scope={scope}
            onScope={setScope}
            tab={tab}
            onTab={setTab}
            onOpen={setView}
          />
        </div>
      )}
      {shown && (
        <GitWindow
          ticketKey={ticketKey}
          isOpen
          view={shown}
          onView={setView}
          onOpenChange={(open) => {
            if (open) return;

            setView(undefined);

            if (!asked) return;

            chatGit.setState({ open: false });
            chatGitAsked.setState({ asked: false });
          }}
        />
      )}
    </>
  );
};

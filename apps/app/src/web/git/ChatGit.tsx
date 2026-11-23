import type { DiffScope } from '@visor/shared/types';
import { type FC, type ReactNode, useState } from 'react';
import { useStore } from 'zustand';

import { DEFAULT_SCOPE } from '@/web/diff/scopes';
import { PaneResize } from '@/web/runs/side-panes/SidePane';
import { SIDE_PANE_MIN, sidePaneRoom, useSidePaneWidth } from '@/web/runs/side-panes/state';

import { chatGit, chatGitAsked } from './chat-git';
import { ChatGitPanel, type ChatGitView } from './ChatGitPanel';
import { GitWindow } from './GitWindow';

type ChatGitProps = {
  ticketKey: string;
  /** Room for a column beside the transcript; without it, Git takes the whole window. */
  column: boolean;
  /** The width the column shares with the transcript, which keeps its own room. */
  room: number;
};

type GitColumnProps = { ticketKey: string; room: number; children: ReactNode };

/** The column at the width the owner dragged it to, resized like the conversation's other panes. */
const GitColumn: FC<GitColumnProps> = ({ ticketKey, room, children }) => {
  const preferred = Math.max(useSidePaneWidth('git') ?? SIDE_PANE_MIN, SIDE_PANE_MIN);
  // Until the workspace is measured there's nothing to fit, so the column opens at its own width.
  const max = room > 0 ? Math.max(SIDE_PANE_MIN, sidePaneRoom(room)) : preferred;
  const width = Math.min(preferred, max);

  return (
    <div className="desktop-run-git" style={{ width }}>
      <PaneResize kind="git" ticketKey={ticketKey} label="Resize Git" space={{ width, max }} />
      {children}
    </div>
  );
};

/**
 * A chat's Git beside its transcript, opening the Git window on a diff, a commit or a changed file.
 * Without room for the column, Git opens as the window itself.
 */
export const ChatGit: FC<ChatGitProps> = ({ ticketKey, column, room }) => {
  const [scope, setScope] = useState<DiffScope>(DEFAULT_SCOPE);
  const [tab, setTab] = useState<'changes' | 'history'>('changes');
  const [view, setView] = useState<ChatGitView>();
  const asked = useStore(chatGitAsked, (state) => state.asked) && !column;
  const shown = view ?? (asked ? { kind: 'diff', scope } : undefined);

  return (
    <>
      {column && (
        <GitColumn ticketKey={ticketKey} room={room}>
          <ChatGitPanel
            ticketKey={ticketKey}
            scope={scope}
            onScope={setScope}
            tab={tab}
            onTab={setTab}
            onOpen={setView}
          />
        </GitColumn>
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

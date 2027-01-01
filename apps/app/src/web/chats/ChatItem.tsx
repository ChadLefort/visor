import { remoteWaitingLabel } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Project } from '@visor/shared/projects/projects';
import { displayTime } from '@visor/shared/time/display-time';
import { orchestratorReason, runOfLabel } from '@visor/shared/workflow/runs';
import { useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { ConversationRow } from '~/web/conversation-actions/ConversationRow';
import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { RowStatus, RowVm } from '~/web/conversation-list/RowStatus';
import { waitingOn } from '~/web/conversation-list/waiting-on';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';
import { useOpenInPane } from '~/web/panes/picker/useOpenInPane';

import { chatMenu } from './chat-menu';
import { RowProject } from './projects/RowProject';
import { RenameChat } from './RenameChat';

type ChatItemProps = {
  chat: Ticket;
  selected: boolean;
  onSelect: (key: string) => void;
  trailing?: ReactNode;
  notice?: ReactNode;
  project?: Project;
};

const ChatStatus: FC<{ chat: Ticket }> = ({ chat }) => {
  if (chat.status === 'running') return <RowStatus item={chat} status="running" label="Working" />;

  const waiting = waitingOn(chat);

  if (waiting) return <RowStatus item={chat} status="waiting" label={waiting} />;

  if (chat.unseenCompletion) return <RowStatus item={chat} status="completed" label="Finished" />;

  return <RowStatus item={chat} />;
};

const linkedAbout = (chat: Ticket): ReactNode => {
  if (chat.linkedFrom) {
    const { instance, chat: from } = chat.linkedFrom;

    return (
      <>
        from
        <LinkedInstanceMark url={instance.url} name={instance.name} label={instance.name} />
        {from.summary}
      </>
    );
  }

  return chat.remoteWaiting ? remoteWaitingLabel(chat.remoteWaiting) : orchestratorReason(chat);
};

export const ChatItem: FC<ChatItemProps> = ({
  chat,
  selected,
  onSelect,
  trailing,
  notice,
  project,
}) => {
  const [renaming, setRenaming] = useState(false);
  const summaryRef = useRef<HTMLSpanElement>(null);
  const openInPane = useOpenInPane();

  return (
    <ConversationRow
      ticket={chat}
      selected={selected}
      onSelect={onSelect}
      textValue={[chat.summary, project && `in ${project.name}`, runOfLabel(chat)]
        .filter(Boolean)
        .join(', ')}
      menu={(actions) => chatMenu(actions, openInPane(chat.key), () => setRenaming(true))}
      trailing={trailing}
      notice={notice}
    >
      <ConversationRowContent
        mark={<ChatStatus chat={chat} />}
        title={chat.summary}
        titleRef={summaryRef}
        about={linkedAbout(chat) ?? displayTime(chat.updatedAt)}
        note={chat.linkedTicket?.key}
      >
        <RowVm vm={chat.vm} />
        <RowProject project={project} />
      </ConversationRowContent>
      <RenameChat
        chat={chat}
        anchorRef={summaryRef}
        isOpen={renaming}
        onOpenChange={(open) => {
          const row = summaryRef.current?.closest<HTMLElement>('[role="row"]');

          setRenaming(open);

          // The menu item it opened from is gone, so focus goes back to the row once the box's
          // underlay stops hiding it.
          if (!open) requestAnimationFrame(() => row?.focus());
        }}
      />
    </ConversationRow>
  );
};

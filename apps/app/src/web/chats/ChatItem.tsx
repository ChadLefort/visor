import { remoteWaitingLabel } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Project } from '@visor/shared/projects/projects';
import { displayTime } from '@visor/shared/time/display-time';
import { orchestratorReason, runOfLabel } from '@visor/shared/workflow/runs';
import { useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { ConversationRow } from '~/web/conversation-actions/ConversationRow';
import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { RowMarks } from '~/web/conversation-list/RowMarks';
import { waitingOn } from '~/web/conversation-list/waiting-on';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';
import { useOpenInPane } from '~/web/panes/picker/useOpenInPane';

import { chatMenu } from './chat-menu';
import { projectStyle } from './projects/project-style';
import { ProjectIcon } from './projects/ProjectIcon';
import { RenameChat } from './RenameChat';

import './assets/chat-item.css';

type ChatItemProps = {
  chat: Ticket;
  selected: boolean;
  onSelect: (key: string) => void;
  lead?: ReactNode;
  trailing?: ReactNode;
  notice?: ReactNode;
  project?: Project;
};

// A chat waits on no one until someone writes back, so it marks only work, a chat it started on
// another instance waiting on the owner there, a question the agent ended on and an unseen answer.
const ChatMarks: FC<{ chat: Ticket }> = ({ chat }) => {
  if (chat.status === 'running') return <RowMarks item={chat} status="running" label="Working" />;

  const waiting = waitingOn(chat);

  if (waiting) return <RowMarks item={chat} status="waiting" label={waiting} />;

  if (chat.unseenCompletion) return <RowMarks item={chat} status="completed" label="Finished" />;

  return <RowMarks item={chat} />;
};

const linkedDetail = (chat: Ticket): ReactNode => {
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
  lead,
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
      className={['chat-item', project?.color && project.color !== 'default' && 'chat-item-tinted']
        .filter(Boolean)
        .join(' ')}
      style={project && projectStyle(project)}
      menu={(actions) => chatMenu(actions, openInPane(chat.key), () => setRenaming(true))}
      lead={lead}
      trailing={trailing}
      notice={notice}
    >
      <ConversationRowContent
        header={
          <>
            <span className="mono" data-time={chat.linkedTicket ? undefined : true}>
              {chat.linkedTicket?.key ?? displayTime(chat.updatedAt)}
            </span>
            <ChatMarks chat={chat} />
          </>
        }
        summary={
          <>
            {project && (
              <span
                className="chat-project"
                role="img"
                aria-label={project.name}
                title={project.name}
              >
                <ProjectIcon project={project} size={14} />
              </span>
            )}
            {chat.summary}
          </>
        }
        summaryRef={summaryRef}
        detail={linkedDetail(chat)}
        detailClassName="chat-linked-detail"
      />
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

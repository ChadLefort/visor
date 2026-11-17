import type { Dashboard } from '@visor/shared/dashboard';
import type { Pin } from '@visor/shared/pins';
import type { Project } from '@visor/shared/types';
import { type FC, useState } from 'react';
import { GridListItem } from 'react-aria-components';

import { ChatItem } from '@/web/chats/ChatItem';
import { useStartNewChat } from '@/web/chats/hooks';
import { ProjectRow } from '@/web/chats/projects/ProjectList';
import { RemoveProject } from '@/web/chats/projects/RemoveProject';
import { ConversationList } from '@/web/conversation-list/ConversationList';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { SectionToggle } from '@/web/shared/SectionToggle';
import { TicketItem } from '@/web/tickets/TicketItem';

import './assets/pins.css';

// A pinned project sits among the pinned chats and tickets, but only they can be picked.
const projectPinKey = (path: string) => `project:${path}`;

type PinnedListProps = { dashboard: Dashboard; selected: string; onSelect: (key: string) => void };

type PinnedItemProps = PinnedListProps & { pin: Pin; onRemoveProject: (project: Project) => void };

const PinnedItem: FC<PinnedItemProps> = ({
  pin,
  dashboard,
  selected,
  onSelect,
  onRemoveProject,
}) => {
  const startNew = useStartNewChat();

  if (pin.kind === 'project') {
    const project = dashboard.projects?.find((item) => item.path === pin.path);

    return (
      project && (
        <GridListItem
          id={projectPinKey(project.path)}
          textValue={project.name}
          className="pinned-project"
        >
          <ProjectRow project={project} onNew={startNew} onRemove={onRemoveProject} />
        </GridListItem>
      )
    );
  }

  const chat = dashboard.chats?.find((item) => item.key === pin.key);

  if (chat) return <ChatItem chat={chat} selected={selected === chat.key} onSelect={onSelect} />;

  const ticket = dashboard.tickets.find((item) => item.key === pin.key);

  return (
    ticket && <TicketItem ticket={ticket} selected={selected === ticket.key} onSelect={onSelect} />
  );
};

/** Pinned chats, tickets and projects, above whichever list the view shows. */
export const PinnedList: FC<PinnedListProps> = ({ dashboard, selected, onSelect }) => {
  const [removing, setRemoving] = useState<Project>();
  const pins = dashboard.pins ?? [];
  const chats = dashboard.chats ?? [];
  const { collapsed, listId, onToggle } = useSectionFold('pinnedCollapsed');

  if (!pins.length) return null;

  return (
    <>
      <div className="ticket-heading">
        <SectionToggle
          label="Pinned"
          count={pins.length}
          collapsed={collapsed}
          controls={listId}
          onToggle={onToggle}
        />
      </div>
      <ConversationList
        id={listId}
        className="ticket-list pinned-list"
        aria-label="Pinned"
        hidden={collapsed}
        selected={selected}
        unselectable={pins.flatMap((pin) =>
          pin.kind === 'project' ? projectPinKey(pin.path) : [],
        )}
      >
        {pins.map((pin) => (
          <PinnedItem
            key={pin.kind === 'project' ? projectPinKey(pin.path) : pin.key}
            pin={pin}
            dashboard={dashboard}
            selected={selected}
            onSelect={onSelect}
            onRemoveProject={setRemoving}
          />
        ))}
      </ConversationList>
      <RemoveProject project={removing} chats={chats} onClose={() => setRemoving(undefined)} />
    </>
  );
};

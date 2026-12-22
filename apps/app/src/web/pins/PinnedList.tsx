import type { Dashboard } from '@visor/shared/home/dashboard';
import { pinKey } from '@visor/shared/home/pins';
import type { Pin } from '@visor/shared/home/pins';
import type { Project } from '@visor/shared/projects/projects';
import { use, useRef, useState } from 'react';
import type { FC } from 'react';
import { GridListItem, useDrop } from 'react-aria-components';

import { ChatItem } from '~/web/chats/ChatItem';
import { useStartNewChat } from '~/web/chats/hooks';
import { ProjectRow } from '~/web/chats/projects/ProjectList';
import { RemoveProject } from '~/web/chats/projects/RemoveProject';
import { ConversationList } from '~/web/conversation-list/ConversationList';
import { droppedText } from '~/web/order/order-drag';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { useRowDrag } from '~/web/sections/row-drag';
import { ROW_TYPE, RowOrderContext } from '~/web/sections/row-order';
import { SectionToggle } from '~/web/shared/SectionToggle';
import { TicketItem } from '~/web/tickets/TicketItem';

import './assets/pins.css';

type PinnedListProps = { dashboard: Dashboard; selected: string; onSelect: (key: string) => void };

type PinnedItemProps = PinnedListProps & { pin: Pin; onRemoveProject: (project: Project) => void };

type PinnedProjectProps = { project: Project; onRemove: (project: Project) => void };

const PinnedProject: FC<PinnedProjectProps> = ({ project, onRemove }) => {
  const startNew = useStartNewChat();
  const order = use(RowOrderContext);
  const key = pinKey({ kind: 'project', path: project.path });

  return (
    <GridListItem
      id={key}
      textValue={project.name}
      className="pinned-project"
      render={useRowDrag(key)}
    >
      <ProjectRow project={project} onNew={startNew} onRemove={onRemove} move={order?.step(key)} />
    </GridListItem>
  );
};

const PinnedItem: FC<PinnedItemProps> = ({
  pin,
  dashboard,
  selected,
  onSelect,
  onRemoveProject,
}) => {
  if (pin.kind === 'project') {
    const project = dashboard.projects?.find((item) => item.path === pin.path);

    return project && <PinnedProject project={project} onRemove={onRemoveProject} />;
  }

  const chat = dashboard.chats?.find((item) => item.key === pin.key);

  if (chat) return <ChatItem chat={chat} selected={selected === chat.key} onSelect={onSelect} />;

  const ticket = dashboard.tickets.find((item) => item.key === pin.key);

  return (
    ticket && <TicketItem ticket={ticket} selected={selected === ticket.key} onSelect={onSelect} />
  );
};

type PinnedHeadingProps = ReturnType<typeof useSectionFold> & { count: number };

const PinnedHeading: FC<PinnedHeadingProps> = ({ count, collapsed, listId, onToggle }) => {
  const order = use(RowOrderContext);
  const ref = useRef<HTMLDivElement>(null);

  const { dropProps, isDropTarget } = useDrop({
    ref,
    isDisabled: !order?.pinning,
    getDropOperation: (types) => (types.has(ROW_TYPE) ? 'move' : 'cancel'),
    onDrop: ({ items }) => {
      void droppedText(items, ROW_TYPE).then((id) => {
        if (id !== undefined) order?.pinFirst(id);
      });
    },
  });

  return (
    <div
      {...dropProps}
      ref={ref}
      className="ticket-heading"
      data-list-heading
      data-landing={isDropTarget ? 'after' : undefined}
    >
      <SectionToggle
        label="Pinned"
        count={count}
        collapsed={collapsed}
        controls={listId}
        onToggle={onToggle}
      />
    </div>
  );
};

export const PinnedList: FC<PinnedListProps> = ({ dashboard, selected, onSelect }) => {
  const [removing, setRemoving] = useState<Project>();
  const pins = dashboard.pins ?? [];
  const fold = useSectionFold('pinnedCollapsed');
  const pinning = use(RowOrderContext)?.pinning ?? false;

  if (!pins.length) {
    return (
      pinning && (
        <div className="pinned-drop-slot">
          <PinnedHeading {...fold} count={0} />
        </div>
      )
    );
  }

  return (
    <>
      <PinnedHeading {...fold} count={pins.length} />
      <ConversationList
        id={fold.listId}
        className="ticket-list pinned-list"
        aria-label="Pinned"
        hidden={fold.collapsed}
        selected={selected}
        unselectable={pins.flatMap((pin) => (pin.kind === 'project' ? pinKey(pin) : []))}
      >
        {pins.map((pin) => (
          <PinnedItem
            key={pinKey(pin)}
            pin={pin}
            dashboard={dashboard}
            selected={selected}
            onSelect={onSelect}
            onRemoveProject={setRemoving}
          />
        ))}
      </ConversationList>
      <RemoveProject project={removing} onClose={() => setRemoving(undefined)} />
    </>
  );
};

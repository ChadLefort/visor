import { Link, useNavigate } from '@tanstack/react-router';
import type { PlanningEvent, PlanningTodo } from '@visor/shared/planning';
import type { Ticket } from '@visor/shared/types';
import { type ContextMenuSections, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls';
import {
  CalendarDays,
  GitPullRequest,
  ListTodo,
  SquareArrowOutUpRight,
  SquareKanban,
  X,
} from 'lucide-react';
import type { FC, ReactNode } from 'react';
import type { PopoverProps } from 'react-aria-components';

import { useCalendarEvent } from '@/web/calendar/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import { LinkPicker } from '@/web/link-picker/LinkPicker';
import type { ChatPlanningLinks } from '@/web/planning/chat-planning-links';
import { eventSearch } from '@/web/planning/event-search';
import { useTodosWith } from '@/web/todos/data';

import type { ChatLinkChanges } from './chat-links';
import { pullOf } from './link-targets';
import { useChatLinkPicker } from './useChatLinkPicker';

const openExternal = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

/** What a header chip links to, with where each opens. */
type HeaderLinkTarget =
  | { kind: 'ticket'; key: string; url?: string }
  | { kind: 'pull'; url: string; label: string }
  | { kind: 'todo'; item: PlanningTodo }
  | { kind: 'event'; item: PlanningEvent };

// Where a chip opens: its page here, then Jira or GitHub when it lives there too.
const useOpenItems = (target: HeaderLinkTarget): ContextMenuSections[number] => {
  const navigate = useNavigate();

  if (target.kind === 'todo')
    return [
      {
        id: 'open',
        label: `Open ${target.item.title}`,
        icon: ListTodo,
        onAction: () => void navigate({ to: '/todos', search: { todo: target.item.id } }),
      },
    ];

  if (target.kind === 'event')
    return [
      {
        id: 'open',
        label: `Open ${target.item.title}`,
        icon: CalendarDays,
        onAction: () => void navigate({ to: '/calendar', search: eventSearch(target.item) }),
      },
    ];

  if (target.kind === 'ticket')
    return [
      {
        id: 'open',
        label: `Open ${target.key}`,
        icon: SquareKanban,
        onAction: () => void navigate({ to: '/jira/$key', params: { key: target.key } }),
      },
      target.url !== undefined && {
        id: 'external',
        label: 'Open in Jira',
        icon: SquareArrowOutUpRight,
        onAction: () => target.url && openExternal(target.url),
      },
    ];

  const pull = pullOf(target.url);

  return [
    pull && {
      id: 'open',
      label: `Open ${target.label}`,
      icon: GitPullRequest,
      onAction: () => void navigate({ to: '/github/$owner/$repo/pull/$number', params: pull }),
    },
    {
      id: 'external',
      label: 'Open in GitHub',
      icon: SquareArrowOutUpRight,
      onAction: () => openExternal(target.url),
    },
  ];
};

const chipName = (target: HeaderLinkTarget) => {
  switch (target.kind) {
    case 'ticket':
      return `Jira ticket ${target.key}`;
    case 'pull':
      return `pull request ${target.label}`;
    case 'todo':
      return `todo ${target.item.title}`;
    case 'event':
      return `event ${target.item.title}`;
  }
};

type RemovableProps = { target: HeaderLinkTarget; onRemove: () => void; children: ReactNode };

/**
 * A header chip a chat can drop, as a Link row's chip is: an × on hover or focus, always on touch,
 * and Remove link in its right-click menu after where it opens.
 */
export const Removable: FC<RemovableProps> = ({ target, onRemove, children }) => {
  const openMenu = useContextMenu();
  const name = chipName(target);

  const menu: ContextMenuSections = [
    useOpenItems(target),
    [{ id: 'remove', label: 'Remove link', icon: X, tone: 'danger', onAction: onRemove }],
  ];

  return (
    <span
      className="header-link-group"
      data-context-menu
      onContextMenu={(event) => openMenu?.(event, menu)}
    >
      {children}
      <IconButton
        label={`Remove link to ${name}`}
        className="header-link-remove"
        onPress={onRemove}
      >
        <X size={14} aria-hidden="true" />
      </IconButton>
    </span>
  );
};

// A todo or event chip comes off only where it names this chat itself; one linked through another,
// like an event's todo, is listed without an ×.
const PlanningChip: FC<{ target: HeaderLinkTarget; removable: boolean; onRemove: () => void }> = ({
  target,
  removable,
  onRemove,
}) => {
  if (target.kind !== 'todo' && target.kind !== 'event') return null;

  const chip =
    target.kind === 'todo' ? (
      <Link className="button header-link" to="/todos" search={{ todo: target.item.id }}>
        <ListTodo size={15} aria-hidden="true" />
        <span className="header-link-title">{target.item.title}</span>
      </Link>
    ) : (
      <Link className="button header-link" to="/calendar" search={eventSearch(target.item)}>
        <CalendarDays size={15} aria-hidden="true" />
        <span className="header-link-title">{target.item.title}</span>
      </Link>
    );

  return removable ? (
    <Removable target={target} onRemove={onRemove}>
      {chip}
    </Removable>
  ) : (
    chip
  );
};

type ChatPlanningProps = { chat: string; links: ChatPlanningLinks };

const EventChip: FC<ChatPlanningProps & { event: PlanningEvent }> = ({ chat, links, event }) => {
  const stored = useCalendarEvent(event.id).data;

  return (
    <PlanningChip
      target={{ kind: 'event', item: event }}
      removable={Boolean(stored?.links?.conversationKeys?.includes(chat))}
      onRemove={() => links.change({ kind: 'event', item: event, set: false })}
    />
  );
};

/** A running chat's todos and events, as chips beside its ticket and pull requests. */
export const ChatPlanningChips: FC<ChatPlanningProps> = ({ chat, links }) => {
  // A linked todo the dashboard doesn't carry, as one done long ago, is asked about by id.
  const todos = useTodosWith(
    useDashboardPart(({ todos }) => todos ?? []).data,
    links.planning?.todos.map(({ id }) => id) ?? [],
  );

  const named = (id: string) =>
    todos.find((todo) => todo.id === id)?.conversationKeys?.includes(chat) ?? false;

  return (
    <>
      {links.planning?.todos.map((todo) => (
        <PlanningChip
          key={todo.id}
          target={{ kind: 'todo', item: todo }}
          removable={named(todo.id)}
          onRemove={() => links.change({ kind: 'todo', item: todo, set: false })}
        />
      ))}
      {links.planning?.events.map((event) => (
        <EventChip key={event.id} chat={chat} links={links} event={event} />
      ))}
    </>
  );
};

type AddChatLinkProps = {
  ticket: Ticket;
  links: ChatLinkChanges;
  planning: ChatPlanningLinks;
  /** The button's look where it sits: a header button, or one of the composer's controls. */
  className?: string;
  placement?: PopoverProps['placement'];
};

/** A running chat's "+ Link", after its header chips and in its composer. */
export const AddChatLink: FC<AddChatLinkProps> = ({
  className = 'button header-link',
  placement = 'bottom end',
  ...picker
}) => <LinkPicker className={className} placement={placement} {...useChatLinkPicker(picker)} />;

import { useQueries } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { chatTickets } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import { parsePullPrefix } from '@visor/shared/github/github';
import { ticketPulls } from '@visor/shared/home/dashboard';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { eventSearch } from '@visor/shared/todos/event-search';
import type { PlanningEvent, PlanningTodo } from '@visor/shared/todos/planning';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls/controls';
import {
  CalendarDays,
  GitPullRequest,
  ListTodo,
  SquareArrowOutUpRight,
  SquareKanban,
  X,
} from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { calendarEventOptions, useCalendarEvent } from '~/web/calendar/hooks';
import { useDashboardPart } from '~/web/data/dashboard';
import { LinkPicker, LinkSheet } from '~/web/link-picker/LinkPicker';
import type { LinkSearchProps } from '~/web/link-picker/LinkSearch';
import { useChatPlanningLinks } from '~/web/planning/chat-planning-links';
import type { ChatPlanningLinks } from '~/web/planning/chat-planning-links';
import { useTodosWith } from '~/web/todos/data';

import { useChatLinkChanges } from './chat-links';
import type { ChatLinkChanges } from './chat-links';

const openExternal = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

type HeaderLinkTarget =
  | { kind: 'ticket'; key: string; url?: string }
  | { kind: 'pull'; url: string; label: string }
  | { kind: 'todo'; item: PlanningTodo }
  | { kind: 'event'; item: PlanningEvent };

const useOpenItems = (target: HeaderLinkTarget): ContextMenuSections[number] => {
  const navigate = useNavigate();

  if (target.kind === 'todo') {
    return [
      {
        id: 'open',
        label: `Open ${target.item.title}`,
        icon: ListTodo,
        onAction: () => void navigate({ to: '/todos', search: { todo: target.item.id } }),
      },
    ];
  }

  if (target.kind === 'event') {
    return [
      {
        id: 'open',
        label: `Open ${target.item.title}`,
        icon: CalendarDays,
        onAction: () => void navigate({ to: '/calendar', search: eventSearch(target.item) }),
      },
    ];
  }

  if (target.kind === 'ticket') {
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
  }

  const pull = parsePullPrefix(target.url);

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

export const ChatPlanningChips: FC<ChatPlanningProps> = ({ chat, links }) => {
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

type ChatLinkPicker = { ticket: Ticket; links: ChatLinkChanges; planning: ChatPlanningLinks };

const changeLink = ({ links, planning }: ChatLinkPicker, choice: LinkChoice, set: boolean) => {
  if (choice.kind === 'ticket') links.change({ ...choice, set });
  else if (choice.kind === 'pull') links.change({ kind: 'pull', url: choice.url, set });
  else if (choice.kind === 'todo' || choice.kind === 'event') planning.change({ ...choice, set });
};

// What the chat has that it can't take off itself: a finished stacked part's pull request, and a
// todo or event linked through another one rather than naming this chat.
const useLocked = (
  { ticket, planning }: ChatLinkPicker,
  todos: { id: string; conversationKeys?: string[] }[],
) => {
  const events = planning.planning?.events ?? [];
  const stored = useQueries({ queries: events.map(({ id }) => calendarEventOptions(id)) });

  const named = (id: string) =>
    todos.find((todo) => todo.id === id)?.conversationKeys?.includes(ticket.key) ?? false;

  return {
    pull: ticket.results.flatMap((result) => result.part?.pullRequest?.url ?? []),
    todo: (planning.planning?.todos ?? []).filter(({ id }) => !named(id)).map(({ id }) => id),
    event: events
      .filter((_, index) => {
        const event = stored[index]?.data;

        return event && !event.links?.conversationKeys?.includes(ticket.key);
      })
      .map(({ id }) => id),
  };
};

const useChatLinkPicker = (picker: ChatLinkPicker): LinkSearchProps => {
  const { ticket, planning } = picker;
  const todos = useDashboardPart(({ todos }) => todos ?? []).data ?? [];

  return {
    offer: { work: true, events: true, todos: todos.filter((todo) => !todo.completedAt) },
    linked: {
      ticket: chatTickets(ticket).map(({ key }) => key),
      pull: ticketPulls(ticket).map(({ url }) => url),
      todo: planning.planning?.todos.map(({ id }) => id) ?? [],
      event: planning.planning?.events.map(({ id }) => id) ?? [],
    },
    locked: useLocked(picker, todos),
    onLink: (choice) => changeLink(picker, choice, true),
    onUnlink: (choice) => changeLink(picker, choice, false),
  };
};

type ChatLinkSheetProps = {
  ticket: Ticket;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

export const ChatLinkSheet: FC<ChatLinkSheetProps> = ({ ticket: reported, ...open }) => {
  const links = useChatLinkChanges(reported);
  const planning = useChatPlanningLinks(reported.key);

  return <LinkSheet {...open} {...useChatLinkPicker({ ticket: links.ticket, links, planning })} />;
};

export const AddChatLink: FC<ChatLinkPicker> = (picker) => (
  <LinkPicker
    className="button header-link"
    placement="bottom end"
    {...useChatLinkPicker(picker)}
  />
);

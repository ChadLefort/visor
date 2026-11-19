import { useQueries } from '@tanstack/react-query';
import { chatTickets } from '@visor/shared/chats';
import type { Ticket } from '@visor/shared/types';

import { calendarEventOptions } from '@/web/calendar/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import type { LinkSearchProps } from '@/web/link-picker/LinkSearch';
import type { LinkChoice } from '@/web/link-picker/useLinkSearch';
import type { ChatPlanningLinks } from '@/web/planning/chat-planning-links';

import type { ChatLinkChanges } from './chat-links';
import { ticketPulls } from './pulls';

type ChatLinkPicker = { ticket: Ticket; links: ChatLinkChanges; planning: ChatPlanningLinks };

// Each kind goes where the backend keeps it: a ticket or pull request on the chat, a todo or event
// on that todo or event.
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

/**
 * What a running chat's "+ Link" offers and does, wherever it sits: tickets, pull requests, open
 * todos and events, each linked or taken off in place.
 */
export const useChatLinkPicker = (picker: ChatLinkPicker): LinkSearchProps => {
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

import { useQueries } from '@tanstack/react-query';
import { chatTickets } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketPulls } from '@visor/shared/home/dashboard';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { chatOffer } from '@visor/shared/link-picker/offer';
import type { Todo } from '@visor/shared/todos/todo-list';

import { calendarEventOptions } from '~/web/calendar/hooks';
import { useDashboardPart } from '~/web/data/dashboard';
import type { LinkSearchProps } from '~/web/link-picker/LinkSearch';
import type { ChatPlanningLinks } from '~/web/planning/chat-planning-links';
import { useTodosWith } from '~/web/todos/data';

import type { ChatLinkChanges } from './chat-links';

type ChatLinkPicker = { ticket: Ticket; links: ChatLinkChanges; planning: ChatPlanningLinks };

const changeLink = ({ links, planning }: ChatLinkPicker, choice: LinkChoice, set: boolean) => {
  if (choice.kind === 'ticket') links.change({ ...choice, set });
  else if (choice.kind === 'pull') links.change({ kind: 'pull', url: choice.url, set });
  else if (choice.kind === 'todo' || choice.kind === 'event') planning.change({ ...choice, set });
};

const useLocked = ({ ticket, planning }: ChatLinkPicker, listed: Todo[] | undefined) => {
  const todos = useTodosWith(listed, planning.planning?.todos.map(({ id }) => id) ?? []);
  const events = planning.planning?.events ?? [];
  const stored = useQueries({ queries: events.map(({ id }) => calendarEventOptions(id)) });

  const named = (id: string) =>
    todos.find((todo) => todo.id === id)?.conversationKeys?.includes(ticket.key) ?? false;

  return {
    pull: ticket.results.flatMap((result) => result.part?.pullRequest?.url ?? []),
    todo: (planning.planning?.todos ?? []).filter(({ id }) => !named(id)).map(({ id }) => id),
    event: events
      .filter((_, index) => !stored[index]?.data?.links?.conversationKeys?.includes(ticket.key))
      .map(({ id }) => id),
  };
};

export const useChatLinkPicker = (picker: ChatLinkPicker) => {
  const { ticket, planning } = picker;
  const todos = useDashboardPart(({ todos }) => todos ?? []).data;

  return {
    offer: chatOffer(todos ?? []),
    linked: {
      ticket: chatTickets(ticket).map(({ key }) => key),
      pull: ticketPulls(ticket).map(({ url }) => url),
      todo: planning.planning?.todos.map(({ id }) => id) ?? [],
      event: planning.planning?.events.map(({ id }) => id) ?? [],
    },
    locked: useLocked(picker, todos),
    onLink: (choice) => changeLink(picker, choice, true),
    onUnlink: (choice) => changeLink(picker, choice, false),
  } satisfies LinkSearchProps;
};

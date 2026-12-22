import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { withChat } from '@visor/shared/todos/planning-links';
import type { TodoDraft } from '@visor/shared/todos/todo-draft';
import { todoSeries } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';

import { useDashboardPart } from '../backend/live';
import { useTodoEvents } from '../planning/useEvents';
import { useLinkEvent } from '../planning/usePlanning';

const NO_CHATS: Ticket[] = [];

export const useTodoLinks = (todo: Todo) => {
  const chats = useDashboardPart((dashboard) => conversationsOf(dashboard)) ?? NO_CHATS;
  const events = useTodoEvents(todo);
  const linkEvent = useLinkEvent();
  const { ticket, conversationKeys: keys = [], urls = [] } = todo;

  const linked: LinkChoice[] = [
    ...(ticket ? [{ kind: 'ticket' as const, key: ticket }] : []),
    ...events.map((item) => ({ kind: 'event' as const, item })),
    ...keys.map((key) => ({
      kind: 'chat' as const,
      key,
      summary: chats.find((chat) => chat.key === key)?.summary ?? key,
    })),
    ...urls.map((url) => ({ kind: 'url' as const, url })),
  ];

  const change = (choice: LinkChoice, set: boolean): Partial<TodoDraft> | undefined => {
    if (choice.kind === 'ticket') return { ticket: set ? choice.key : undefined };

    if (choice.kind === 'chat') return { conversationKeys: withChat(keys, choice.key, set) };

    if (choice.kind === 'url') return { urlsText: withChat(urls, choice.url, set).join('\n') };

    if (choice.kind === 'event') {
      linkEvent({ id: choice.item.id, field: 'todoIds', linked: todoSeries(todo), set });
    }

    return undefined;
  };

  return { chats, linked, change };
};

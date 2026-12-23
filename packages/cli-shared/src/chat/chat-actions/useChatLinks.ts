import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { chatTickets } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import { linksOf, ticketPulls } from '@visor/shared/home/dashboard';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';

import { conversationActions } from '../backend/actions';
import { useLinkEvent, usePlanning } from '../planning/usePlanning';
import { useLinkTodoChat } from '../work/useLinkTodoChat';

export const useChatLinks = (ticket: Ticket) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();
  const planning = usePlanning(ticket.key);
  const linkEvent = useLinkEvent();
  const linkTodo = useLinkTodoChat();
  const { link } = conversationActions(chats, ticket.key);

  const linked: LinkChoice[] = [
    ...chatTickets(ticket).map((each) => ({ kind: 'ticket' as const, ...each })),
    ...ticketPulls(ticket).map((pull) => ({ kind: 'pull' as const, ...pull })),
    ...(planning?.todos ?? []).map((item) => ({ kind: 'todo' as const, item })),
    ...(planning?.events ?? []).map((item) => ({ kind: 'event' as const, item })),
  ];

  const change = (choice: LinkChoice, set: boolean) => {
    if (choice.kind === 'ticket') run(() => link({ ...choice, set }));
    else if (choice.kind === 'todo') linkTodo(choice.item.id, ticket.key, set);
    else if (choice.kind === 'event') {
      linkEvent({ id: choice.item.id, field: 'conversationKeys', linked: ticket.key, set });
    } else if (choice.kind === 'pull') {
      if (linksOf(ticket).pulls.some(({ id, fixed }) => fixed && id === choice.url)) {
        toast('A finished part opened this pull request, so it stays linked.', 'info');
      } else run(() => link({ kind: 'pull', url: choice.url, set }));
    }
  };

  return { linked, change };
};

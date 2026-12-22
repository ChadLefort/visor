import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { stageNameOf } from '@visor/shared/chats/ticket';
import { displayTime } from '@visor/shared/time/display-time';

type Readable = { title: string; about?: string; text: string; plain?: boolean };

export const DESCRIPTION = 'description';
export const ORIGINAL = 'original';

export const resultTarget = (recordedAt: string) => `result ${recordedAt}`;

export const checklistTarget = (id: string) => `checklist ${id}`;

export const readable = (
  { ticket, todos = [] }: ConversationSnapshot,
  target?: string,
): Readable | undefined => {
  if (target === DESCRIPTION) return { title: ticket.summary, text: ticket.description };

  if (target === ORIGINAL) {
    return {
      title: 'Original ticket document',
      text: ticket.descriptionDocument ?? '',
      plain: true,
    };
  }

  const result = ticket.results.find(({ recordedAt }) => resultTarget(recordedAt) === target);

  if (result) {
    return {
      title: stageNameOf(ticket, result.stage),
      about: displayTime(result.recordedAt),
      text: [result.summary, ...(result.blockers ?? [])].join('\n\n'),
    };
  }

  const todo = todos.find(({ id }) => checklistTarget(id) === target);

  return todo && { title: todo.subject, text: todo.detail ?? '' };
};

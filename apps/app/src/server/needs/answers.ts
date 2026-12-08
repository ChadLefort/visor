import { openQuestion, outsidePrompt } from '@visor/shared/agents/ask-question';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import type { Message, Ticket } from '@visor/shared/types';
import { LRUCache } from 'lru-cache';

export const offeredAnswers = (messages: readonly Message[]): string[] => {
  const question = openQuestion(messages);

  if (!question) return suggestedReplies(messages)?.replies ?? [];

  return outsidePrompt(question).options.flatMap(({ label }) =>
    label.trim() ? [label.trim()] : [],
  );
};

export const createAnswerCache = (messages: (key: string) => Promise<readonly Message[]>) => {
  const held = new LRUCache<string, { at: string; answers: Promise<string[]> }>({ max: 64 });

  const read = (ticket: Ticket) => {
    const found = held.get(ticket.key);

    if (found?.at === ticket.updatedAt) return found.answers;

    const answers = messages(ticket.key).then(offeredAnswers, () => []);

    held.set(ticket.key, { at: ticket.updatedAt, answers });

    return answers;
  };

  return read;
};

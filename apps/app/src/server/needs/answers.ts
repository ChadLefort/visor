import { readSuggestedReplies } from '@visor/shared/suggested-replies';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { Message, Ticket } from '@visor/shared/types';
import { MAX_PARSE_LENGTH } from '@visor/shared/wire';
import * as z from 'zod/mini';

const parse = (text: string): unknown => {
  if (text.length > MAX_PARSE_LENGTH) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const QuestionSchema = z.object({
  options: z.array(z.catch(z.object({ label: z.string() }), { label: '' })),
});

const questionOptions = (input: unknown) => {
  const question = z.safeParse(QuestionSchema, input);

  return question.success
    ? question.data.options.flatMap(({ label }) => (label.trim() ? [label.trim()] : []))
    : [];
};

export const offeredAnswers = (messages: readonly Message[]): string[] => {
  const message = messages.findLast(
    (item) =>
      item.role === 'user' ||
      ((item.toolName === TOOL_NAMES.ask_question ||
        item.toolName === TOOL_NAMES.suggest_replies) &&
        !item.error),
  );

  if (message?.role !== 'tool') return [];

  const input = parse(message.toolArguments ?? '');

  return message.toolName === TOOL_NAMES.ask_question
    ? questionOptions(input)
    : (readSuggestedReplies(input)?.replies ?? []);
};

export const createAnswerCache = (messages: (key: string) => Promise<readonly Message[]>) => {
  const held = new Map<string, { at: string; answers: Promise<string[]> }>();

  const read = (ticket: Ticket) => {
    const found = held.get(ticket.key);

    if (found?.at === ticket.updatedAt) return found.answers;

    const answers = messages(ticket.key).then(offeredAnswers, () => []);

    held.set(ticket.key, { at: ticket.updatedAt, answers });

    if (held.size > 64) held.delete(held.keys().next().value ?? '');

    return answers;
  };

  return read;
};

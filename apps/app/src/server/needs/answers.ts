import { askMode, outsidePrompt, readAskedQuestion } from '@visor/shared/agents/ask-question';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import type { Message, Ticket } from '@visor/shared/types';
import { MAX_PARSE_LENGTH } from '@visor/shared/wire';

const parse = (text: string): unknown => {
  if (text.length > MAX_PARSE_LENGTH) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const questionOptions = (input: unknown) => {
  const asked = readAskedQuestion(input);

  return asked
    ? outsidePrompt(asked).options.flatMap(({ label }) => (label.trim() ? [label.trim()] : []))
    : [];
};

const refused = (messages: readonly Message[], call: Message) =>
  Boolean(call.error) ||
  messages.some(
    (item) => item.toolPhase === 'result' && item.toolCallId === call.toolCallId && item.error,
  );

export const offeredAnswers = (messages: readonly Message[]): string[] => {
  const message = messages.findLast(
    (item) => item.role === 'user' || (askMode(item) && item.toolPhase !== 'result'),
  );

  if (message?.role !== 'tool' || refused(messages, message)) return [];

  return askMode(message) === 'waiting'
    ? questionOptions(parse(message.toolArguments ?? ''))
    : (suggestedReplies(messages)?.replies ?? []);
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

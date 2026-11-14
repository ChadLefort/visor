import { isRecord, MAX_PARSE_LENGTH } from '@visor/shared/json-shape';
import { readSuggestedReplies } from '@visor/shared/suggested-replies';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { Message } from '@visor/shared/types';

const parse = (text: string): unknown => {
  if (text.length > MAX_PARSE_LENGTH) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const questionOptions = (input: unknown) =>
  isRecord(input) && Array.isArray(input.options)
    ? input.options.flatMap((option) =>
        isRecord(option) && typeof option.label === 'string' && option.label.trim()
          ? [option.label.trim()]
          : [],
      )
    : [];

/**
 * The answers the agent offered at the end of its turn, from `ask_question` or `suggest_replies`,
 * until the owner sends another message. Picking one sends it as the owner's reply, as the app does.
 */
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

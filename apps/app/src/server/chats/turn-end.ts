import { readSuggestedReplies } from '@visor/shared/suggested-replies';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { Message } from '@visor/shared/types';

export type Question = { question: string; options: { label: string; description?: string }[] };

/** The last thing the assistant said, trimmed; a tool's own output doesn't count. */
export const lastAssistantText = (messages: readonly Message[]) =>
  messages
    .findLast((message) => message.role === 'assistant' && !message.toolName && message.text.trim())
    ?.text.trim();

const parseQuestion = (value: string | undefined): Question | undefined => {
  try {
    const parsed: unknown = JSON.parse(value ?? '');

    if (!parsed || typeof parsed !== 'object') return undefined;

    const { question, options } = parsed as Record<string, unknown>;

    return typeof question === 'string' && Array.isArray(options)
      ? { question, options: options as Question['options'] }
      : undefined;
  } catch {
    // Malformed historical question output is not an actionable question.

    return undefined;
  }
};

/** The question Visor asked last, while the owner hasn't answered it yet. */
export const pendingQuestion = (messages: Message[]) => {
  const asked = messages.findLastIndex(
    (message) => message.toolName === TOOL_NAMES.ask_question && message.toolPhase === 'call',
  );

  // A background subagent's report isn't the owner answering.
  const answered = messages.findLastIndex(
    (message) => message.role === 'user' && message.source !== 'agent',
  );

  const call = asked > answered ? messages[asked] : undefined;
  const question = parseQuestion(call?.toolArguments);

  // The id tells this question from a later one with the same options.
  return call && question ? { ...question, id: call.id } : undefined;
};

const parseOffer = (value: string | undefined) => {
  try {
    return readSuggestedReplies(JSON.parse(value ?? ''));
  } catch {
    return undefined;
  }
};

// Like the buttons under the answer, any message after them, a subagent's report too, ends the offer.
const offeredReplies = (messages: Message[]) => {
  const offered = messages.findLastIndex(
    (message) =>
      message.toolName === TOOL_NAMES.suggest_replies &&
      message.toolPhase === 'result' &&
      !message.error,
  );

  const answered = messages.findLastIndex((message) => message.role === 'user');

  if (offered === -1 || offered < answered) return undefined;

  const { toolCallId } = messages[offered] ?? {};

  const call = messages.findLast(
    (message) => message.toolPhase === 'call' && message.toolCallId === toolCallId,
  );

  const offer = parseOffer(call?.toolArguments);

  // Calls from before the question was asked for list the replies instead.
  return offer && (offer.question ?? `Suggested replies: ${offer.replies.join(' · ')}`);
};

/** What the agent ended its turn asking the owner, a question or suggested replies, until they answer. */
export const ownerQuestion = (messages: Message[]) =>
  pendingQuestion(messages)?.question ?? offeredReplies(messages);

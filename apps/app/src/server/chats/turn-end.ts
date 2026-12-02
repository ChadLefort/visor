import { outsidePrompt, readAskedQuestion } from '@visor/shared/ask-question';
import { readSuggestedReplies } from '@visor/shared/suggested-replies';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';
import type { Message } from '@visor/shared/types';

export const lastAssistantText = (messages: readonly Message[]) =>
  messages
    .findLast((message) => message.role === 'assistant' && !message.toolName && message.text.trim())
    ?.text.trim();

const parseQuestion = (value: string | undefined) => {
  try {
    return readAskedQuestion(JSON.parse(value ?? ''));
  } catch {
    // Malformed historical question output is not an actionable question.

    return undefined;
  }
};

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
  return call && question ? { ...outsidePrompt(question), id: call.id } : undefined;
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

  // A call without a question lists the replies instead.
  return offer && (offer.question ?? `Suggested replies: ${offer.replies.join(' · ')}`);
};

export const ownerQuestion = (messages: Message[]) =>
  pendingQuestion(messages)?.question ?? offeredReplies(messages);

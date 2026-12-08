import { openQuestion, outsidePrompt } from '@visor/shared/agents/ask-question';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import type { Message } from '@visor/shared/types';

export const lastAssistantText = (messages: readonly Message[]) =>
  messages
    .findLast((message) => message.role === 'assistant' && !message.toolName && message.text.trim())
    ?.text.trim();

export const pendingQuestion = (messages: readonly Message[]) => {
  const question = openQuestion(messages);

  // The id tells this question from a later one with the same options.
  return question && { ...outsidePrompt(question), id: question.id };
};

// Like the buttons under the answer, any message after them, a subagent's report too, ends the offer.
const offeredReplies = (messages: Message[]) => {
  const offer = suggestedReplies(messages);

  // A call without a question lists the replies instead.
  return offer && (offer.question ?? `Suggested replies: ${offer.replies.join(' · ')}`);
};

export const ownerQuestion = (messages: Message[]) =>
  pendingQuestion(messages)?.question ?? offeredReplies(messages);

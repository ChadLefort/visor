import { openQuestion, outsidePrompt } from '@visor/shared/agents/ask-question';
import type { Message } from '@visor/shared/chats/transcript';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';

export const lastAssistantText = (messages: readonly Message[]) =>
  messages
    .findLast((message) => message.role === 'assistant' && !message.toolName && message.text.trim())
    ?.text.trim();

export const pendingQuestion = (messages: readonly Message[]) => {
  const question = openQuestion(messages);

  return question && { ...outsidePrompt(question), id: question.id };
};

const offeredReplies = (messages: Message[], dismissed?: string) => {
  const offer = suggestedReplies(messages, dismissed);

  return offer && (offer.question ?? `Suggested replies: ${offer.replies.join(' · ')}`);
};

export const ownerQuestion = (messages: Message[], dismissed?: string) =>
  pendingQuestion(messages)?.question ?? offeredReplies(messages, dismissed);

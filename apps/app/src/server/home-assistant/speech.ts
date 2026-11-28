import type { Message } from '@visor/shared/types';

import { lastAssistantText, type Question } from '~/server/chats/turn-end';
import { speakable } from '~/server/speech/speakable';

/** What the voice says for a finished turn: its last reply, or the problem that ended it. */
export const spokenReply = (messages: Message[]) => {
  const reply = lastAssistantText(messages);

  if (reply) return speakable(reply);

  return messages.some((message) => message.error)
    ? 'Visor ran into a problem. The details are in the chat.'
    : '';
};

export const spokenQuestion = ({ question, options }: Question) => {
  const labels = options.map((option) => option.label);
  const choices = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}` : '';

  return speakable(choices ? `${question} ${choices}?` : question);
};

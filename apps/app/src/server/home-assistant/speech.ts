import type { AskedQuestion } from '@visor/shared/agents/ask-question';
import type { Message } from '@visor/shared/chats/transcript';

import { lastAssistantText } from '~/server/chats/turn-end';
import { speakable } from '~/server/speech/speakable';

export const ASK_FIRST =
  'Speech is misheard, so always ask first before anything reaches a lock, a garage door or an alarm, also through a scene, a script, a toggle or `all`. For those, however clear the request, act only once they say yes.';

export const spokenReply = (messages: Message[]) => {
  const reply = lastAssistantText(messages);

  if (reply) return speakable(reply);

  return messages.some((message) => message.error)
    ? 'Visor ran into a problem. The details are in the chat.'
    : '';
};

export const spokenQuestion = ({ question, options }: AskedQuestion) => {
  const labels = options.map((option) => option.label);
  const choices = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}` : '';

  return speakable(choices ? `${question} ${choices}?` : question);
};

import type { AskedQuestion } from '@visor/shared/agents/ask-question';
import type { Message } from '@visor/shared/chats/transcript';
import { lastAssistantText } from '@visor/shared/chats/turn';

import { speakable } from '~/server/speech/speakable';

export const ASK_FIRST =
  "Speech is misheard, so Visor holds a call that reaches a lock, a garage door or an alarm, also through a scene or a script, until the owner says yes. Make the call right away, ask what the refusal says to ask, and make the same call again once they say yes. Visor can't tell a switch or button that opens a door from any other, so always ask first before using one.";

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

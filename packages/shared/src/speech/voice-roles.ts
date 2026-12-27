import type { Message } from '../chats/transcript';
import { parseVoiceMessage } from './speech';

export const voiceRoles = (messages: Message[], settled: boolean) => {
  const roles = new Map<string, 'reply' | 'listen'>();
  let spoken = false;
  let last: string | undefined;

  for (const message of messages) {
    if (message.source === 'agent') continue;

    if (message.role === 'user') {
      if (spoken && last) roles.set(last, 'reply');

      spoken = Boolean(parseVoiceMessage(message.text));
      last = undefined;
    } else if (message.role === 'assistant' && message.text.trim() && !message.error) {
      roles.set(message.id, 'listen');
      last = message.id;
    }
  }

  if (spoken && last && settled) roles.set(last, 'reply');

  return roles;
};

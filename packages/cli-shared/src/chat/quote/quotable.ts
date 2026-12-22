import type { Message } from '@visor/shared/chats/transcript';

import { userText } from '../transcript/user-text';

export const quotable = ({ role, source, shell, thinking, text }: Message) => {
  if (source || shell || thinking !== undefined) return '';

  if (role === 'assistant') return text.trim();

  return role === 'user' ? userText(text).text : '';
};

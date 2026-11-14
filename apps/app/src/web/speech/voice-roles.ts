import { parseVoiceMessage } from '@visor/shared/speech';
import type { Message } from '@visor/shared/types';

/**
 * How each of Visor's replies offers its voice: the turn's last reply to a voice message speaks on
 * its own once the turn is done, like a voice note back on Discord; any other reply has Listen.
 */
export const voiceRoles = (messages: Message[], settled: boolean) => {
  const roles = new Map<string, 'reply' | 'listen'>();
  let spoken = false;
  let last: string | undefined;

  for (const message of messages) {
    // A background subagent's report lands mid-turn; the owner's voice message still owns the turn.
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

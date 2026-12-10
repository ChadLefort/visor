import type { Ticket } from '@visor/shared/chats/ticket';
import { useStore } from 'zustand';

import { choose, preferences } from '~/web/preferences/store';

import { useSpeechReady } from './hooks';

const setVoiceChoice = (key: string, enabled: boolean) => choose('voices', key, enabled);

export const useConversationVoice = (ticket: Ticket) => {
  const speech = useSpeechReady();
  const chosen = useStore(preferences, (state): boolean | undefined => state.voices[ticket.key]);
  const on = chosen ?? speech?.listen ?? false;

  return speech?.speaking
    ? {
        on,
        conversation: chosen === true,
        toggle: () => setVoiceChoice(ticket.key, chosen !== true),
      }
    : undefined;
};

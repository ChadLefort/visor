import type { Ticket } from '@visor/shared/types';
import { useStore } from 'zustand';

import { choose, preferences } from '@/web/preferences/store';

import { useSpeechReady } from './hooks';

/** What `/voice` last chose for one conversation, if it ever ran here. */
export const voiceChoice = (key: string): boolean | undefined => preferences.getState().voices[key];

export const setVoiceChoice = (key: string, enabled: boolean) => choose('voices', key, enabled);

/**
 * Visor's voice in one conversation: what `/voice` chose here, or else the Bot, Voice setting, which
 * starts off. Undefined until this machine can speak, so nothing offers it before then.
 */
export const useConversationVoice = (ticket: Ticket) => {
  const speech = useSpeechReady();
  const chosen = useStore(preferences, (state): boolean | undefined => state.voices[ticket.key]);
  const on = chosen ?? speech?.listen ?? false;

  return speech?.speaking ? { on, toggle: () => setVoiceChoice(ticket.key, !on) } : undefined;
};

import { parseRequest } from '@visor/shared/responses';
import {
  DEFAULT_VOICE,
  VoiceChoiceSchema,
  type VoiceId,
  VoiceIdSchema,
} from '@visor/shared/speech';
import * as z from 'zod/mini';

import { ownerDoc } from '@/server/database/owner-doc';
import type { FeatureContext } from '@/server/runtime/feature-context';

/** The voice Visor speaks in, for every device on this instance. */
const voiceChoice = ownerDoc<{ voice: VoiceId }>('durable.voice-choice', () => ({
  voice: DEFAULT_VOICE,
}));

// A voice a later version drops falls back to the default rather than leaving Visor silent.
export const readVoice = async (store: FeatureContext) => {
  const voice = z.safeParse(VoiceIdSchema, (await voiceChoice.read(store))?.voice);

  return voice.success ? voice.data : DEFAULT_VOICE;
};

export const parseVoiceChoice = (input: unknown) =>
  parseRequest(VoiceChoiceSchema, input, 'Pick one of Visor’s voices.');

export const saveVoice = async (store: FeatureContext, { voice }: { voice: VoiceId }) => {
  await voiceChoice.write(store, (doc) => {
    doc.voice = voice;
  });

  return readVoice(store);
};

import { defineDoc } from '@earendil-works/pi-durable';
import { parseRequest } from '@visor/shared/responses';
import {
  DEFAULT_VOICE,
  VoiceChoiceSchema,
  type VoiceId,
  VoiceIdSchema,
} from '@visor/shared/speech';
import * as z from 'zod/mini';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';

/** The voice Visor speaks in, for every device on this instance. */
const VoiceChoiceDoc = defineDoc<{ voice: VoiceId }>({
  kind: 'durable.voice-choice',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ voice: DEFAULT_VOICE }),
});

// A voice a later version drops falls back to the default rather than leaving Visor silent.
export const readVoice = async ({ harness, root, context }: FeatureContext) => {
  const saved = await harness().snapshot(VoiceChoiceDoc, root().id, context);
  const voice = z.safeParse(VoiceIdSchema, saved?.voice);

  return voice.success ? voice.data : DEFAULT_VOICE;
};

export const parseVoiceChoice = (input: unknown) =>
  parseRequest(VoiceChoiceSchema, input, 'Pick one of Visor’s voices.');

export const saveVoice = async (store: FeatureContext, { voice }: { voice: VoiceId }) => {
  const root = store.root();

  await root.commit(async (tx) => {
    (await tx.doc(VoiceChoiceDoc, root.id)).voice = voice;
  }, store.context);

  return readVoice(store);
};

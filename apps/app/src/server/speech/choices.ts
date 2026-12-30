import { DICTATION, DictationModelIdSchema } from '@visor/shared/speech/dictation';
import { DEFAULT_VOICE, VoiceIdSchema } from '@visor/shared/speech/speech';
import * as z from 'zod/mini';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

const ownerChoice = <T extends string | boolean>(
  kind: string,
  field: string,
  schema: z.ZodMiniType<T>,
  fallback: T,
) => {
  const chosen = ownerDoc<Record<string, string | boolean>>(kind, () => ({ [field]: fallback }));

  const read = async (store: FeatureContext) =>
    z.safeParse(schema, (await chosen.read(store))?.[field]).data ?? fallback;

  return {
    read,
    save: async (store: FeatureContext, value: T) => {
      await chosen.write(store, (doc) => {
        doc[field] = value;
      });

      return read(store);
    },
  };
};

export const voiceChoice = ownerChoice(
  'durable.voice-choice',
  'voice',
  VoiceIdSchema,
  DEFAULT_VOICE,
);

export const dictationChoice = ownerChoice(
  'durable.dictation-choice',
  'model',
  DictationModelIdSchema,
  DICTATION.defaultModel,
);

export const listenChoice = ownerChoice('durable.listen', 'enabled', z.boolean(), false);

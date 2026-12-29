import { DICTATION, DictationModelIdSchema } from '@visor/shared/speech/dictation';
import type { DictationModelId } from '@visor/shared/speech/dictation';
import * as z from 'zod/mini';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

const dictationChoice = ownerDoc<{ model: DictationModelId }>('durable.dictation-choice', () => ({
  model: DICTATION.defaultModel,
}));

export const readDictation = async (store: FeatureContext) => {
  const model = z.safeParse(DictationModelIdSchema, (await dictationChoice.read(store))?.model);

  return model.success ? model.data : DICTATION.defaultModel;
};

export const saveDictation = async (
  store: FeatureContext,
  { model }: { model: DictationModelId },
) => {
  await dictationChoice.write(store, (doc) => {
    doc.model = model;
  });

  return readDictation(store);
};

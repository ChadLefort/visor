import type { Models } from '@earendil-works/pi-ai';
import { clampThinkingLevel } from '@earendil-works/pi-ai/models';
import type { ModelRef } from '@earendil-works/pi-durable';
import type { ThinkingLevel } from '@visor/shared/models/model-options';
import { runsInVm, sameModelIn } from '@visor/shared/vms/vm-models';
import type { REPLACED_BY } from '@visor/shared/vms/vm-models';

type Wanted = { model?: ModelRef | undefined; thinkingLevel: ThinkingLevel };

export type Replaced = {
  model: ModelRef;
  thinkingLevel: ThinkingLevel;
  replaced: keyof typeof REPLACED_BY;
};

const availableIn = async (models: Models, model: ModelRef) =>
  (await models.getAvailable(model.provider)).find(({ id }) => id === model.modelId);

export const replacedInVm = async (
  { models, inVm }: { models: Models; inVm: boolean },
  { model: wanted, thinkingLevel }: Wanted,
  chats: ModelRef | undefined,
): Promise<Replaced | undefined> => {
  if (!inVm || !wanted || runsInVm(wanted)) return undefined;

  for (const [replaced, model] of [
    ['same', sameModelIn(wanted)],
    ['chat', chats],
  ] as const) {
    const found = model && (await availableIn(models, model));

    if (found) return { model, thinkingLevel: clampThinkingLevel(found, thinkingLevel), replaced };
  }

  return undefined;
};

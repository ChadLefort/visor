import type { AssistantMessage } from '@earendil-works/pi-ai';
import { defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { refusedReason } from '@visor/shared/models/model-availability';
import type {
  ModelAvailability,
  ModelFallback,
  ModelMark,
} from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/models/model-options';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { refusalOf } from './refusal';

const logger = getLogger(['visor', 'models', 'availability']);

type ModelRef = { provider: string; modelId: string };

type AvailabilityState = {
  marks: Record<string, ModelMark>;
  fallbacks: Record<string, ModelFallback>;
};

const availabilityDoc = ownerDoc<AvailabilityState>('durable.model-availability', () => ({
  marks: {},
  fallbacks: {},
}));

const sameModel = (a: ModelRef, b: ModelRef) =>
  a.provider === b.provider && a.modelId === b.modelId;

const readState = async (store: FeatureContext) => {
  const doc = await availabilityDoc.read(store);

  return { marks: { ...doc?.marks }, fallbacks: { ...doc?.fallbacks } };
};

const change = async (store: FeatureContext, edit: (state: AvailabilityState) => void) => {
  const state = await readState(store);
  const edited = structuredClone(state);

  edit(edited);

  if (!Bun.deepEquals(edited, state)) await availabilityDoc.write(store, edit);
};

const dropFallbacks = (state: AvailabilityState, test: (fallback: ModelFallback) => boolean) => {
  for (const [source, fallback] of Object.entries(state.fallbacks)) {
    if (test(fallback)) delete state.fallbacks[source];
  }
};

const sameFallback = (a: ModelFallback | undefined, b: ModelFallback) =>
  Boolean(
    a &&
    sameModel(a.model, b.model) &&
    a.reason === b.reason &&
    a.ranOn?.provider === b.ranOn?.provider &&
    a.ranOn?.modelId === b.ranOn?.modelId,
  );

export const readModelAvailability = async (store: FeatureContext): Promise<ModelAvailability> => {
  const state = await readState(store);

  return {
    marks: Object.values(state.marks).filter((mark) => mark.kind === 'refused'),
    fallbacks: Object.values(state.fallbacks),
  };
};

/**
 * The fallbacks that still need the owner: each source's saved model is the one that fell back.
 * `saved` is undefined when it isn't known, and null when the source is gone.
 */
export const liveFallbacks = (
  fallbacks: readonly ModelFallback[],
  saved: (fallback: ModelFallback) => ModelRef | null | undefined,
) =>
  fallbacks.filter((fallback) => {
    const model = saved(fallback);

    return model === undefined || (model !== null && sameModel(model, fallback.model));
  });

export const createModelAvailability = (store: FeatureContext) => ({
  read: () => readState(store),
  mark: (mark: ModelMark) =>
    change(store, ({ marks }) => {
      const reference = modelReference(mark.provider, mark.modelId);
      const found = marks[reference];

      if (found?.kind !== mark.kind || found.reason !== mark.reason) marks[reference] = { ...mark };
    }),
  clear: (model: ModelRef) =>
    change(store, (state) => {
      delete state.marks[modelReference(model.provider, model.modelId)];
      dropFallbacks(state, (fallback) => sameModel(fallback.model, model));
    }),
  clearProvider: (provider: string) =>
    change(store, (state) => {
      for (const [key, mark] of Object.entries(state.marks)) {
        if (mark.provider === provider && mark.kind === 'refused') delete state.marks[key];
      }

      dropFallbacks(state, (fallback) => fallback.model.provider === provider);
    }),
  fellBack: (fallback: ModelFallback) =>
    change(store, ({ fallbacks }) => {
      if (!sameFallback(fallbacks[fallback.source], fallback)) {
        fallbacks[fallback.source] = structuredClone(fallback);
      }
    }),
  forget: (sources: readonly string[]) =>
    change(store, ({ fallbacks }) => {
      for (const source of sources) delete fallbacks[source];
    }),
});

export type ModelAvailabilityStore = ReturnType<typeof createModelAvailability>;

const answered = new Set<AssistantMessage['stopReason']>(['stop', 'length', 'toolUse']);

const noteResponse = async (store: ModelAvailabilityStore, message: AssistantMessage) => {
  const model = { provider: message.provider, modelId: message.model };

  if (answered.has(message.stopReason)) {
    await store.clear(model);

    return;
  }

  const why = refusalOf(message);

  if (!why) return;

  await store.mark({
    ...model,
    kind: 'refused',
    reason: refusedReason(model.provider, why),
    since: new Date(message.timestamp || Date.now()).toISOString(),
  });
};

export const createAvailabilityWatch = (store: ModelAvailabilityStore) =>
  defineExtension({
    name: 'durable.model-availability',
    hooks: [
      hook(GenerationTask, {
        afterResponse: async (message) => {
          await noteResponse(store, message).catch((error: unknown) => {
            logger.warning("A model's availability couldn't be saved: {error}", { error });
          });
        },
      }),
    ],
  });

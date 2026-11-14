import type { AssistantMessage } from '@earendil-works/pi-ai';
import { defineDoc, defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import {
  type ModelAvailability,
  type ModelFallback,
  type ModelMark,
  modelReference,
  refusedReason,
} from '@visor/shared/models/model-availability';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';

import { refusalOf } from './refusal';

const logger = getLogger(['visor', 'models', 'availability']);

type ModelRef = { provider: string; modelId: string };

/**
 * Models Visor can't run, by `provider/model`, and what runs on its own that fell back to the
 * default model or stopped because of one, by source.
 */
const ModelAvailabilityDoc = defineDoc<{
  marks: Record<string, ModelMark>;
  fallbacks: Record<string, ModelFallback>;
}>({
  kind: 'durable.model-availability',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ marks: {}, fallbacks: {} }),
});

type AvailabilityState = {
  marks: Record<string, ModelMark>;
  fallbacks: Record<string, ModelFallback>;
};

const sameModel = (a: ModelRef, b: ModelRef) =>
  a.provider === b.provider && a.modelId === b.modelId;

const readState = async ({ harness, root, context }: FeatureContext) => {
  const doc = await harness().snapshot(ModelAvailabilityDoc, root().id, context);

  return { marks: { ...doc?.marks }, fallbacks: { ...doc?.fallbacks } };
};

// Commits only when the change does something, so a run that went as before costs no commit.
const change = async (
  store: FeatureContext,
  needed: (state: AvailabilityState) => boolean,
  edit: (state: AvailabilityState) => void,
) => {
  if (!needed(await readState(store))) return;

  const conversation = store.root();

  await conversation.commit(async (tx) => {
    const doc = await tx.doc(ModelAvailabilityDoc, conversation.id);

    if (needed(doc)) edit(doc);
  }, store.context);
};

const dropFallbacks = (state: AvailabilityState, test: (fallback: ModelFallback) => boolean) => {
  for (const [source, fallback] of Object.entries(state.fallbacks))
    if (test(fallback)) delete state.fallbacks[source];
};

// A fallback for the same model, reason and outcome keeps the time it began.
const sameFallback = (a: ModelFallback | undefined, b: ModelFallback) =>
  Boolean(
    a &&
    sameModel(a.model, b.model) &&
    a.reason === b.reason &&
    a.ranOn?.provider === b.ranOn?.provider &&
    a.ranOn?.modelId === b.ranOn?.modelId,
  );

/** Every mark, and every fallback that's been recorded. */
export const readModelAvailability = async (store: FeatureContext): Promise<ModelAvailability> => {
  const state = await readState(store);

  // Only refusals are kept: whether a model is in the catalog is read live, never from a mark.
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
  /** Marks a model unavailable, keeping when it began while the kind and reason stay the same. */
  mark: (mark: ModelMark) =>
    change(
      store,
      ({ marks }) => {
        const found = marks[modelReference(mark)];

        return !found || found.kind !== mark.kind || found.reason !== mark.reason;
      },
      ({ marks }) => {
        marks[modelReference(mark)] = { ...mark };
      },
    ),
  /** The model works again: its mark goes, and so does every fallback from it. */
  clear: (model: ModelRef) =>
    change(
      store,
      ({ marks, fallbacks }) =>
        modelReference(model) in marks ||
        Object.values(fallbacks).some((fallback) => sameModel(fallback.model, model)),
      (state) => {
        delete state.marks[modelReference(model)];
        dropFallbacks(state, (fallback) => sameModel(fallback.model, model));
      },
    ),
  /** The owner signed in to the provider again, so its refusals may be over. */
  clearProvider: (provider: string) => {
    const refused = (mark: ModelMark) => mark.provider === provider && mark.kind === 'refused';
    const from = (fallback: ModelFallback) => fallback.model.provider === provider;

    return change(
      store,
      ({ marks, fallbacks }) =>
        Object.values(marks).some(refused) || Object.values(fallbacks).some(from),
      (state) => {
        for (const [key, mark] of Object.entries(state.marks))
          if (refused(mark)) delete state.marks[key];

        dropFallbacks(state, from);
      },
    );
  },
  fellBack: (fallback: ModelFallback) =>
    change(
      store,
      ({ fallbacks }) => !sameFallback(fallbacks[fallback.source], fallback),
      ({ fallbacks }) => {
        fallbacks[fallback.source] = structuredClone(fallback);
      },
    ),
  /** Sources that are gone, or name another model now, need nothing from the owner. */
  forget: (sources: readonly string[]) =>
    change(
      store,
      ({ fallbacks }) => sources.some((source) => source in fallbacks),
      ({ fallbacks }) => {
        for (const source of sources) delete fallbacks[source];
      },
    ),
  /** The source ran on its own model, so it needs nothing from the owner. */
  ranOnOwn: (source: string) =>
    change(
      store,
      ({ fallbacks }) => source in fallbacks,
      ({ fallbacks }) => {
        delete fallbacks[source];
      },
    ),
});

export type ModelAvailabilityStore = ReturnType<typeof createModelAvailability>;

const answered = new Set<AssistantMessage['stopReason']>(['stop', 'length', 'toolUse']);

/** What one finished response says about its model: refused, working, or nothing either way. */
export const noteResponse = async (store: ModelAvailabilityStore, message: AssistantMessage) => {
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

/** Watches every response: a refusal marks its model, and an answer clears the mark. */
export const createAvailabilityWatch = (store: ModelAvailabilityStore) =>
  defineExtension({
    name: 'durable.model-availability',
    hooks: [
      hook(GenerationTask, {
        afterResponse: async (message) => {
          // Availability is a note on the side; it never fails the run it watches.
          await noteResponse(store, message).catch((error: unknown) => {
            logger.warning("A model's availability couldn't be saved: {error}", { error });
          });
        },
      }),
    ],
  });

import type { Api, Model, Models } from '@earendil-works/pi-ai';
import {
  defineDoc,
  defineExtension,
  GenerationTask,
  hook,
  ProviderDoc,
} from '@earendil-works/pi-durable';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { readOwner } from '~/server/workflow/documents';

// The models with a Fast row on OpenAI's pricing page; `priority` is the same tier as `fast`.
const FAST_MODELS = new Set([
  'gpt-6.1-sol',
  'gpt-6-sol',
  'gpt-6-luna',
  'gpt-6-astra',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-5.5',
  'gpt-5.4',
  'gpt-5.4-mini',
  'gpt-5.3-codex',
  'gpt-5.2',
  'gpt-5.1',
  'gpt-5',
  'gpt-5-mini',
  'gpt-4.1',
  'gpt-4.1-mini',
  'gpt-4.1-nano',
  'gpt-4o',
  'gpt-4o-mini',
  'o3',
  'o4-mini',
]);

const FAST_PROVIDERS = ['openai', 'openai-codex'];

export const supportsFast = (model: Pick<Model<Api>, 'provider' | 'id'>) =>
  FAST_PROVIDERS.includes(model.provider) && FAST_MODELS.has(model.id);

/** Whether a ticket or chat answers in fast mode; its subagents follow it. */
export const FastDoc = defineDoc<{ on: boolean }>({
  kind: 'durable.fast',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ on: false }),
});

const withFastTier = (payload: unknown) =>
  payload && typeof payload === 'object' ? { ...payload, service_tier: 'priority' } : payload;

// Pi Durable sends the same stream options for every conversation, so the hook marks each fast
// conversation's provider session and the models ask for the fast tier on those.
export const createFastMode = () => {
  const sessions = new Set<string>();

  const extension = defineExtension({
    name: 'durable.fast',
    hooks: [
      hook(GenerationTask, {
        beforeRequest: async (_request, api, context) => {
          const owner = await readOwner(api, api.conversationId, context);
          const on = (await api.snapshot(FastDoc, owner, context))?.on === true;
          const session = (await api.snapshot(ProviderDoc, api.conversationId, context))?.sessionId;

          if (!session) return undefined;

          if (on) sessions.add(session);
          else sessions.delete(session);

          return undefined;
        },
      }),
    ],
  });

  const streamSimple =
    (models: Models): Models['streamSimple'] =>
    (model, request, options) => {
      if (!options?.sessionId || !sessions.has(options.sessionId) || !supportsFast(model))
        return models.streamSimple(model, request, options);

      const { onPayload } = options;

      return models.streamSimple(model, request, {
        ...options,
        onPayload: async (payload, target) =>
          withFastTier((await onPayload?.(payload, target)) ?? payload),
      });
    };

  return {
    extension,
    models: (models: Models): Models =>
      new Proxy(models, {
        get: (target, property) =>
          property === 'streamSimple' ? streamSimple(target) : Reflect.get(target, property),
      }),
  };
};

export type FastMode = ReturnType<typeof createFastMode>;

import type { Context } from '@earendil-works/chord/context';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { Api, AssistantMessage, Model, Models } from '@earendil-works/pi-ai';
import {
  CompactionTask,
  defineExtension,
  GenerationTask,
  hook,
  ProviderDoc,
} from '@earendil-works/pi-durable';
import type { HookApi } from '@earendil-works/pi-durable';

import { providerTraits } from '~/server/models/provider-traits';
import { waitsForPlace } from '~/server/vms/runs-here';
import { readOwnedItem } from '~/server/workflow/documents';

const UNSANDBOXED_ONLY =
  "This provider's own tools work outside the sandbox, so only a conversation without one can use it, and only to answer a message. Pick another model.";

const refusal = (model: Model<Api>): AssistantMessage => ({
  role: 'assistant',
  content: [],
  api: model.api,
  provider: model.provider,
  model: model.id,
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: 'error',
  errorMessage: UNSANDBOXED_ONLY,
  timestamp: Date.now(),
});

const refusedStream = (model: Model<Api>) => {
  const stream = createAssistantMessageEventStream();
  const error = refusal(model);

  stream.push({ type: 'error', reason: 'error', error });
  stream.end();

  return stream;
};

const STREAMS = new Set(['stream', 'streamSimple']);
const COMPLETIONS = new Set(['complete', 'completeSimple']);

type Refused = (model: Model<Api>, options?: { sessionId?: string }) => boolean;

const gateModels = (models: Models, refused: Refused): Models =>
  new Proxy(models, {
    get: (target, property) => {
      const value: unknown = Reflect.get(target, property);

      if (typeof value !== 'function' || typeof property !== 'string') return value;

      const call = (model: Model<Api>, request: unknown, options?: { sessionId?: string }) =>
        value.call(target, model, request, options) as unknown;

      if (STREAMS.has(property)) {
        return (model: Model<Api>, request: unknown, options?: { sessionId?: string }) =>
          refused(model, options) ? refusedStream(model) : call(model, request, options);
      }

      if (COMPLETIONS.has(property)) {
        return (model: Model<Api>, request: unknown, options?: { sessionId?: string }) =>
          refused(model, options) ? Promise.resolve(refusal(model)) : call(model, request, options);
      }

      return value;
    },
  });

/**
 * Keeps a sandboxed conversation off the providers whose own tools would run outside the sandbox,
 * and keeps those providers to answering messages. Pi Durable sends the same stream options for
 * every conversation, so a hook before each generation records which provider sessions belong to
 * conversations outside the sandbox, and the models refuse a provider like that for any other
 * request: a compaction, one from a sandboxed conversation, or one nothing has recorded.
 */
export const createNativeToolsGate = () => {
  const open = new Set<string>();

  const record = async (api: HookApi, context: Context) => {
    const session = (await api.snapshot(ProviderDoc, api.conversationId, context))?.sessionId;

    if (!session) return undefined;

    const { item } = await readOwnedItem(api, api.conversationId, context);

    if (item?.sandboxed || waitsForPlace(item)) open.delete(session);
    else open.add(session);

    return undefined;
  };

  const close = async (api: HookApi, context: Context) => {
    const session = (await api.snapshot(ProviderDoc, api.conversationId, context))?.sessionId;

    if (session) open.delete(session);

    return undefined;
  };

  const extension = defineExtension({
    name: 'durable.native-tools',
    hooks: [
      hook(GenerationTask, { beforeRequest: (_request, api, context) => record(api, context) }),
      hook(CompactionTask, { beforeCompact: (_compaction, api, context) => close(api, context) }),
    ],
  });

  const refused: Refused = (model, options) =>
    providerTraits(model.provider).ownTools === true &&
    !(options?.sessionId && open.has(options.sessionId));

  return { extension, models: (models: Models) => gateModels(models, refused) };
};

export type NativeToolsGate = ReturnType<typeof createNativeToolsGate>;

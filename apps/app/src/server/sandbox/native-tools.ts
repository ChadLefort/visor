import type { Context } from '@earendil-works/chord/context';
import {
  type Api,
  type AssistantMessage,
  createAssistantMessageEventStream,
  type Model,
  type Models,
} from '@earendil-works/pi-ai';
import {
  CompactionTask,
  defineExtension,
  GenerationTask,
  hook,
  type HookApi,
  ProviderDoc,
} from '@earendil-works/pi-durable';

import { sandboxedConversation } from './tools';

// Providers that bring tools of their own, which run wherever the provider runs: outside the
// sandbox. Antigravity's server has its own file and shell tools.
const NATIVE_TOOL_PROVIDERS: ReadonlySet<string> = new Set(['antigravity-acp']);

const UNSANDBOXED_ONLY =
  "This provider's own tools work outside the sandbox, so only conversations without one can use it. Pick another model.";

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

/**
 * Keeps a sandboxed conversation off the providers whose own tools would run outside the sandbox.
 * Pi Durable sends the same stream options for every conversation, so a hook before each request,
 * and each compaction, records which provider sessions belong to conversations outside the sandbox,
 * and the models refuse a provider like that for any other session, one nothing has recorded too.
 */
export const createNativeToolsGate = () => {
  const open = new Set<string>();

  const record = async (api: HookApi, context: Context) => {
    const session = (await api.snapshot(ProviderDoc, api.conversationId, context))?.sessionId;

    if (!session) return undefined;

    if (await sandboxedConversation(api, context)) open.delete(session);
    else open.add(session);

    return undefined;
  };

  const extension = defineExtension({
    name: 'durable.native-tools',
    hooks: [
      hook(GenerationTask, { beforeRequest: (_request, api, context) => record(api, context) }),
      hook(CompactionTask, { beforeCompact: (_compaction, api, context) => record(api, context) }),
    ],
  });

  const refused = (model: Model<Api>, options?: { sessionId?: string }) =>
    NATIVE_TOOL_PROVIDERS.has(model.provider) &&
    !(options?.sessionId && open.has(options.sessionId));

  return {
    extension,
    models: (models: Models): Models =>
      new Proxy(models, {
        get: (target, property) => {
          const value: unknown = Reflect.get(target, property);

          if (typeof value !== 'function' || typeof property !== 'string') return value;

          const call = (model: Model<Api>, request: unknown, options?: { sessionId?: string }) =>
            value.call(target, model, request, options);

          if (STREAMS.has(property))
            return (model: Model<Api>, request: unknown, options?: { sessionId?: string }) =>
              refused(model, options) ? refusedStream(model) : call(model, request, options);

          if (COMPLETIONS.has(property))
            return (model: Model<Api>, request: unknown, options?: { sessionId?: string }) =>
              refused(model, options)
                ? Promise.resolve(refusal(model))
                : call(model, request, options);

          return value;
        },
      }),
  };
};

export type NativeToolsGate = ReturnType<typeof createNativeToolsGate>;

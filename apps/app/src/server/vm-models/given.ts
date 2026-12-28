import { join } from 'node:path';

import { streamProxy } from '@earendil-works/pi-agent-core';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type {
  AssistantMessage,
  AssistantMessageEvent,
  ProviderStreams,
} from '@earendil-works/pi-ai';
import { createModels, createProvider } from '@earendil-works/pi-ai/models';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';

import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import { createSerial } from '~/server/runtime/serialize';

import type { ModelCalls, SessionFacts } from './calls';
import { GivenModelsSchema } from './offers';
import type { GivenModels, GivenProvider } from './offers';

export const givenModelsPath = (profile: string) => join(profile, 'given-models.json');

const ELSEWHERE = 'visor://your-computer';

type Relay = {
  calls: Pick<ModelCalls, 'begin'>;
  about: (sessionId?: string) => SessionFacts;
};

// oxlint-disable-next-line visor/comments -- what Pi's streamProxy leaves out of a message
// It drops the fields a provider needs to get its own reply back as history, such as `redacted` and
// `diagnostics`, so the message that the owner's computer finished takes the place of its copy.
const withWhole = (
  event: AssistantMessageEvent,
  whole: AssistantMessage,
): AssistantMessageEvent => {
  const reason = 'reason' in event ? event.reason : undefined;

  if (reason !== whole.stopReason) return event;

  if (event.type === 'done') return { ...event, message: whole };

  return event.type === 'error' ? { ...event, error: whole } : event;
};

const relayTo = ({ calls, about }: Relay): ProviderStreams => {
  const stream: ProviderStreams['streamSimple'] = (model, context, options) => {
    const relayed = createAssistantMessageEventStream();
    const { authToken, proxyUrl, message, end } = calls.begin(about(options?.sessionId));

    const pass = async () => {
      for await (const event of streamProxy(model, context, { ...options, authToken, proxyUrl })) {
        const whole = message();

        relayed.push(whole ? withWhole(event, whole) : event);
      }

      end();
      relayed.end();
    };

    void pass();

    return relayed;
  };

  return { stream, streamSimple: stream };
};

const noLogin = async (): Promise<never> => {
  throw new Error('Sign in to models in Visor on your computer.');
};

const providerFor = ({ id, name, subscription, models }: GivenProvider, api: ProviderStreams) =>
  createProvider({
    id,
    name,
    baseUrl: ELSEWHERE,
    models: models.map((model) => ({ ...model, baseUrl: ELSEWHERE })),
    auth: {
      apiKey: {
        name: 'Your computer',
        check: async () => ({ type: subscription ? 'oauth' : 'api_key', source: 'Your computer' }),
        resolve: async () => ({ auth: { apiKey: 'on-your-computer' }, source: 'Your computer' }),
      },
      oauth: {
        name,
        isSubscription: subscription,
        login: noLogin,
        refresh: async (login) => login,
        toAuth: async () => ({ apiKey: 'on-your-computer' }),
      },
    },
    api,
  });

export const createGivenModels = (path: string, relay: Relay) => {
  const api = relayTo(relay);
  const inTurn = createSerial();

  const { promise: had, resolve: have } = Promise.withResolvers<void>();

  const read = async (): Promise<GivenModels | undefined> => {
    const saved: unknown = await Bun.file(path)
      .json()
      .catch(() => undefined);

    return GivenModelsSchema.safeParse(saved).data;
  };

  void read().then((given) => given && have());

  const createRuntime = async () => {
    const models = createModels();

    for (const provider of (await read())?.providers ?? []) {
      models.setProvider(providerFor(provider, api));
    }

    return Object.assign(models, {
      registerNativeProvider: models.setProvider.bind(models),
      isUsingSubscription: (id: string) =>
        models.getProvider(id)?.auth.oauth?.isSubscription === true,
    });
  };

  return {
    modelOptions: {
      createRuntime,
      readGlobalSettings: () => ({}),
    } satisfies ApplicationModelsOptions,
    keep: (given: GivenModels, load: () => Promise<void>) =>
      inTurn(async () => {
        if (Bun.deepEquals(await read(), given)) return;

        await writeFileAtomic(path, JSON.stringify(given));
        await load();
        have();
      }),
    had,
  };
};

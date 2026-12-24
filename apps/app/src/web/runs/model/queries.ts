import { queryOptions, useQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { Session } from '@visor/shared/auth/auth';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import type {
  AgentStatus,
  ConversationSnapshot,
  ModelCatalog,
} from '@visor/shared/chats/conversation';
import {
  ModelOptionSchema,
  modelReference,
  ThinkingLevelSchema,
} from '@visor/shared/models/model-options';
import type { ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';
import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { selectModelUsage } from '@visor/shared/models/provider-usage';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { ModelsApp } from '~/server/models/route';
import { conversation, keyed } from '~/web/data/conversations';
import {
  MODEL_CATALOGS_KEY,
  modelCatalogKey,
  SESSION_KEY,
  snapshotKey,
} from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

const models = hc<ModelsApp>('/api');

export const useModelCatalog = (key: string) =>
  useQuery({
    queryKey: modelCatalogKey(key),
    queryFn: ({ signal }) => call(conversation.models.$get(keyed(key), { init: { signal } })),
    enabled: Boolean(key),
    staleTime: QUERY_TIMING.lookups.fresh,
  });

const AgentPickSchema = z.object({
  kind: z.enum(['model', 'thinking', 'fast']),
  model: ModelOptionSchema,
  thinkingLevel: ThinkingLevelSchema,
  fast: z.optional(z.boolean()),
});

type AgentPick = z.infer<typeof AgentPickSchema>;

/** The chat's choice over what it runs on; other providers' limits go until the chat reports its own. */
const withChoice = (
  { providerUsage, ...agent }: AgentStatus,
  { model, thinkingLevel, fast }: Pick<AgentPick, 'model' | 'thinkingLevel' | 'fast'>,
): AgentStatus => ({
  ...agent,
  ...(providerUsage &&
  (providerUsage.providerId === null || providerUsage.providerId === model.provider)
    ? { providerUsage: selectModelUsage(providerUsage, model.id) }
    : {}),
  model,
  thinkingLevel,
  fast: fast ?? agent.fast,
  context: { ...agent.context, window: model.contextWindow },
});

const pickFailure = ({ kind, model, thinkingLevel, fast }: AgentPick) => {
  if (kind === 'model') return `switch to ${model.name}`;

  if (kind === 'thinking') return `set thinking to ${thinkingLevel}`;

  return `turn fast mode ${fast ? 'on' : 'off'}`;
};

/** `show` lays pending picks over what the chat reported so live updates can't undo them. */
export const useAgentPicks = (key: string) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['agent-settings', key],
    schema: AgentPickSchema,
    send: ({ model, thinkingLevel, fast }: AgentPick) =>
      call(
        conversation.settings.$post({
          ...keyed(key),
          json: {
            provider: model.provider,
            modelId: model.id,
            thinkingLevel,
            ...(fast === undefined ? {} : { fast }),
          },
        }),
      ),
    confirm: async (client, _pick, choice) => {
      const queryKey = snapshotKey(key);

      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<ConversationSnapshot>(
        queryKey,
        (current) => current && { ...current, agent: withChoice(current.agent, choice) },
      );
    },
    failed: pickFailure,
    retry: true,
    refresh: (client) => refreshDashboard(client, { conversation: key, streamed: true }),
  });

  return {
    show: (agent: AgentStatus) => pending.reduce(withChoice, agent),
    model: (agent: AgentStatus, model: ModelOption) => {
      const next = settingsForModel(model, agent.thinkingLevel);

      if (next) push({ kind: 'model', model, thinkingLevel: next.thinkingLevel });
    },
    thinking: ({ model }: AgentStatus, thinkingLevel: ThinkingLevel) =>
      push({ kind: 'thinking', model, thinkingLevel }),
    fast: ({ model, thinkingLevel }: AgentStatus, fast: boolean) =>
      push({ kind: 'fast', model, thinkingLevel, fast }),
  };
};

export const availableModelCatalogOptions = queryOptions({
  queryKey: modelCatalogKey('available'),
  queryFn: ({ signal }) => call(models.models.available.$get(undefined, { init: { signal } })),
  staleTime: QUERY_TIMING.lookups.fresh,
  retry: false,
});

export const useAvailableModelCatalog = () => useQuery(availableModelCatalogOptions);

const chatAgentKey = (provider?: string, model?: string) =>
  ['chat-agent', provider, model] as const;

export const chatAgentOptions = (provider?: string, model?: string) =>
  queryOptions({
    queryKey: chatAgentKey(provider, model),
    queryFn: ({ signal }) =>
      call(models['chat-agent'].$get({ query: { provider, model } }, { init: { signal } })),
  });

const FavoriteChangeSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  name: z.string(),
  favorite: z.boolean(),
});

type FavoriteChange = z.infer<typeof FavoriteChangeSchema>;

const FAVORITE_CHANGES = ['model-favorites'] as const;

const applyFavorites = (favorites: readonly string[], changes: readonly FavoriteChange[]) =>
  changes.reduce<string[]>(
    (list, { provider, modelId, favorite }) => {
      const reference = modelReference(provider, modelId);
      const rest = list.filter((each) => each !== reference);

      return favorite ? [...rest, reference] : rest;
    },
    [...favorites],
  );

const signedOut = (client: QueryClient) =>
  client.getQueryData<Session>(SESSION_KEY)?.authenticated === false;

const writeFavorites = async (client: QueryClient, favorites: readonly string[]) => {
  const starred = new Set(favorites);

  const lists = client
    .getQueryCache()
    .findAll({ queryKey: MODEL_CATALOGS_KEY })
    .flatMap(({ queryKey, state }) => {
      const catalog = ModelCatalogSchema.safeParse(state.data);

      return catalog.success && catalog.data.preferences
        ? [{ queryKey, catalog: catalog.data, preferences: catalog.data.preferences }]
        : [];
    });

  // A read already on its way may predate the star, so those go first.
  await Promise.all(lists.map(({ queryKey }) => client.cancelQueries({ queryKey, exact: true })));

  for (const { queryKey, catalog, preferences } of lists) {
    client.setQueryData<ModelCatalog>(queryKey, {
      ...catalog,
      preferences: {
        ...preferences,
        favorites: [
          ...new Set(
            [...catalog.models, ...(catalog.hidden ?? [])]
              .map((model) => modelReference(model.provider, model.id))
              .filter((reference) => starred.has(reference)),
          ),
        ],
      },
    });
  }
};

export const useModelFavorites = (
  key: string | undefined,
  preferences?: ModelPickerPreferences,
) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: FAVORITE_CHANGES,
    schema: FavoriteChangeSchema,
    send: ({ provider, modelId, favorite }: FavoriteChange) => {
      const json = { provider, modelId, favorite };

      return key
        ? call(conversation['model-favorites'].$post({ ...keyed(key), json }))
        : call(models['model-favorites'].$post({ json }));
    },
    confirm: async (client, _change, { favorites }) => {
      if (!signedOut(client)) await writeFavorites(client, favorites);
    },
    failed: ({ name, favorite }) =>
      favorite ? `add ${name} to favorites` : `take ${name} out of favorites`,
    retry: true,
    refresh: async () => undefined,
  });

  return {
    preferences: preferences && {
      ...preferences,
      favorites: applyFavorites(preferences.favorites, pending),
    },
    star: (model: ModelOption, favorite: boolean) =>
      push({ provider: model.provider, modelId: model.id, name: model.name, favorite }),
  };
};

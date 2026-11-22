import { type QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import { type Session } from '@visor/shared/auth';
import {
  type AgentStatus,
  type ConversationSnapshot,
  type ModelCatalog,
  ModelCatalogSchema,
} from '@visor/shared/conversation';
import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { settingsForModel } from '@visor/shared/models/model-settings';
import {
  type ModelOption,
  ModelOptionSchema,
  modelReference,
  type ThinkingLevel,
  ThinkingLevelSchema,
} from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { ModelsApp } from '@/server/models/route';
import { conversation, keyed } from '@/web/data/conversations';
import { modelCatalogKey, SESSION_KEY, snapshotKey } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { useOptimisticChanges } from '@/web/shared/useOptimisticChanges';

const models = hc<ModelsApp>('/api');

export const useModelCatalog = (key: string) =>
  useQuery({
    queryKey: modelCatalogKey(key),
    queryFn: ({ signal }) => call(conversation.models.$get(keyed(key), { init: { signal } })),
    enabled: Boolean(key),
    staleTime: 5 * 60_000,
  });

/** A model, thinking level or fast mode picked for a chat, whole so it shows before Pi answers. */
const AgentPickSchema = z.object({
  kind: z.enum(['model', 'thinking', 'fast']),
  model: ModelOptionSchema,
  thinkingLevel: ThinkingLevelSchema,
  fast: z.optional(z.boolean()),
});

type AgentPick = z.infer<typeof AgentPickSchema>;

/**
 * What the chat runs on with a choice laid over it; leaving fast out keeps what it was. The context
 * window is the model's, and another provider's usage limits go until the chat reports its own.
 */
const withChoice = (
  { providerUsage, ...agent }: AgentStatus,
  { model, thinkingLevel, fast }: Pick<AgentPick, 'model' | 'thinkingLevel' | 'fast'>,
): AgentStatus => ({
  ...agent,
  ...(providerUsage &&
  (providerUsage.providerId === null || providerUsage.providerId === model.provider)
    ? { providerUsage }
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

/**
 * Picks a chat's model, thinking level and fast mode at once, for its next request as before, and
 * takes a refused pick back with a toast saying why. `show` lays the picks still on their way over
 * what the chat last reported, so its live updates can't undo them; each pick goes from what
 * `show` gave, so quick picks build on each other.
 */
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
    // The answer is just the chat's new choice, which goes into its snapshot by its own key.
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

/** The models new chats, the default and voice can use: only those with a working login here. */
export const availableModelCatalogOptions = queryOptions({
  queryKey: modelCatalogKey('available'),
  queryFn: ({ signal }) => call(models.models.available.$get(undefined, { init: { signal } })),
  staleTime: 5 * 60_000,
  retry: false,
});

export const useAvailableModelCatalog = () => useQuery(availableModelCatalogOptions);

/** The model a new chat starts on with a provider, or the default, and that account's limits. */
export const chatAgentOptions = (provider?: string) =>
  queryOptions({
    queryKey: ['chat-agent', provider],
    queryFn: ({ signal }) =>
      call(models['chat-agent'].$get({ query: { provider } }, { init: { signal } })),
  });

/** A star put on a model or taken off, with its name to say which if that fails. */
const FavoriteChangeSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  name: z.string(),
  favorite: z.boolean(),
});

type FavoriteChange = z.infer<typeof FavoriteChangeSchema>;

// Favorites are Visor's own, one set for every picker, so each shows the stars on their way.
const FAVORITE_CHANGES = ['model-favorites'] as const;

/** Favorites with these stars laid over them, as `provider/modelId`. */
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

/**
 * Writes the favorites, as the server now has them, into every model list the page has read, each
 * by its own key and as the server lists them: those it shows or leaves out, in its order. Only a
 * cached answer that reads as a model list is touched.
 */
const writeFavorites = async (client: QueryClient, favorites: readonly string[]) => {
  const starred = new Set(favorites);

  const lists = client
    .getQueryCache()
    .findAll({ queryKey: ['models'] })
    .flatMap(({ queryKey, state }) => {
      const catalog = ModelCatalogSchema.safeParse(state.data);

      return catalog.success && catalog.data.preferences
        ? [{ queryKey, catalog: catalog.data, preferences: catalog.data.preferences }]
        : [];
    });

  // A read already on its way may predate the star, so those go first.
  await Promise.all(lists.map(({ queryKey }) => client.cancelQueries({ queryKey, exact: true })));

  for (const { queryKey, catalog, preferences } of lists)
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
};

/**
 * Stars and unstars models at once, laid over `preferences`, and takes a star back with a toast if
 * the server refuses it. The server answers with the favorites, which go into every list read, so
 * none is read again.
 */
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
    // The answers already left every list right, so nothing is read again.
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

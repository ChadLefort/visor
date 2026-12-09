import { queryOptions, useQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { ModelVisibility } from '@visor/shared/chats/conversation';
import type { ModelOption } from '@visor/shared/models/model-options';
import { isOffered } from '@visor/shared/models/model-preferences';
import type { ChosenModels } from '@visor/shared/models/model-preferences';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { ModelsApp } from '~/server/models/route';
import { MODEL_CATALOGS_KEY } from '~/web/data/query-keys';
import { useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

const models = hc<ModelsApp>('/api');

const VISIBILITY_KEY = ['model-visibility'] as const;

const modelVisibilityOptions = queryOptions({
  queryKey: VISIBILITY_KEY,
  queryFn: ({ signal }) => call(models['model-visibility'].$get(undefined, { init: { signal } })),
  staleTime: 60_000,
});

const ChoiceSchema = z.object({ provider: z.string(), chosen: z.nullable(z.array(z.string())) });

type Choice = z.infer<typeof ChoiceSchema>;

const applyChoices = (chosen: ChosenModels, changes: readonly Choice[]) =>
  changes.reduce<ChosenModels>((next, change) => {
    const { [change.provider]: _replaced, ...rest } = next;

    return change.chosen ? { ...rest, [change.provider]: change.chosen } : rest;
  }, chosen);

export type ProviderGroup = {
  provider: string;
  models: ModelOption[];
  chosen?: readonly string[];
  shown: number;
};

export const providerGroups = (all: readonly ModelOption[], chosen: ChosenModels) => {
  const groups = new Map<string, ProviderGroup>();

  for (const model of all) {
    const group = groups.get(model.provider) ?? {
      provider: model.provider,
      models: [],
      chosen: Object.hasOwn(chosen, model.provider) ? chosen[model.provider] : undefined,
      shown: 0,
    };

    group.models.push(model);

    if (isOffered(chosen, model)) group.shown++;

    groups.set(model.provider, group);
  }

  return [...groups.values()];
};

export const toggled = (group: ProviderGroup, id: string, on: boolean) =>
  group.models
    .map((model) => model.id)
    .filter((each) => (each === id ? on : (group.chosen ?? []).includes(each)));

const refreshPickers = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: MODEL_CATALOGS_KEY });

export const usePickerModels = () => {
  const visibility = useQuery(modelVisibilityOptions);

  const { pending, push } = useOptimisticChanges({
    mutationKey: VISIBILITY_KEY,
    schema: ChoiceSchema,
    send: (json: Choice) => call(models['model-visibility'].$post({ json })),
    confirm: async (client, _change, answer: ModelVisibility) => {
      await client.cancelQueries({ queryKey: VISIBILITY_KEY, exact: true });
      client.setQueryData(VISIBILITY_KEY, answer);
    },
    failed: ({ provider, chosen }) =>
      chosen ? `change which ${provider} models show` : `show every ${provider} model`,
    // Each change carries the provider's whole list as it was then, so asking again later could undo
    // the switches made since; the toast says what failed, and the switch is there to try again.
    retry: false,
    refresh: refreshPickers,
  });

  return {
    visibility,
    chosen: visibility.data && applyChoices(visibility.data.chosen, pending),
    choose: (provider: string, chosen: readonly string[] | null) =>
      push({ provider, chosen: chosen && [...chosen] }),
  };
};

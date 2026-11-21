import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CopilotUsageSources } from '@visor/shared/models/provider-usage';
import type { LoginMethod, ModelLoginProvider, ModelLoginStatus } from '@visor/shared/setup';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '@/server/models/route';
import type { SetupApp } from '@/server/setup/route';
import { USAGE_KEY } from '@/web/usage/usage-query';

const MODELS_KEY = ['setup', 'models'] as const;
const setup = hc<SetupApp>('/api').setup;

/** Which providers are signed in, and the sign-in in progress; checked often while one runs. */
export const modelLoginsOptions = queryOptions({
  queryKey: MODELS_KEY,
  queryFn: async ({ client, signal }) => {
    const before = client.getQueryData<ModelLoginStatus>(MODELS_KEY)?.login;
    const status = await call(setup.models.$get(undefined, { init: { signal } }));

    // A finished sign-in changes which models the pickers offer.
    if (before?.status === 'waiting' && status.login?.status === 'done') {
      void client.invalidateQueries({ queryKey: ['models'] });
    }

    return status;
  },
  refetchInterval: (query) => (query.state.data?.login?.status === 'waiting' ? 1500 : false),
});

export const useModelLogins = () => useQuery(modelLoginsOptions);

// Starting a sign-in answers with it; answering and cancelling only say they went through.
const useModelAction = <Input>(send: (input: Input) => Promise<unknown>) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: send,
    onSettled: () => client.invalidateQueries({ queryKey: MODELS_KEY }),
  });
};

export const useStartModelLogin = () =>
  useModelAction((input: { provider: ModelLoginProvider; method: LoginMethod }) =>
    call(setup.models.login.$post({ json: input })),
  );

export const useAnswerModelLogin = () =>
  useModelAction((value: string) => call(setup.models.answer.$post({ json: { value } })));

export const useSignOutModelLogin = () =>
  useModelAction((provider: ModelLoginProvider) =>
    call(setup.models.logout.$post({ json: { provider } })),
  );

const copilotUsage = hc<ModelsApp>('/api').usage.copilot;

const COPILOT_USAGE_KEY = [...USAGE_KEY, 'copilot'] as const;

/** Where Copilot's usage can come from, read live each time the menu opens. */
export const useCopilotUsageSources = () =>
  useQuery({
    queryKey: COPILOT_USAGE_KEY,
    queryFn: ({ signal }) => call(copilotUsage.$get(undefined, { init: { signal } })),
    staleTime: 0,
  });

/** Reads Copilot's usage from the owner's own seat, or an organization's pool, from now on. */
export const useChooseCopilotUsage = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (organization: string | null) =>
      call(copilotUsage.$put({ json: { organization } })),
    onSuccess: (_answer, organization) =>
      client.setQueryData<CopilotUsageSources>(
        COPILOT_USAGE_KEY,
        (sources) => sources && { ...sources, organization },
      ),
    // The readings refetch from the new pool too.
    onSettled: () => client.invalidateQueries({ queryKey: USAGE_KEY }),
  });
};

export const useCancelModelLogin = () =>
  useModelAction((_: undefined) => call(setup.models.cancel.$post()));

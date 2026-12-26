import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CopilotUsageSources } from '@visor/shared/models/provider-usage';
import { signsItselfIn } from '@visor/shared/setup/provider-copy';
import { MODEL_LOGIN_POLL_MS } from '@visor/shared/setup/setup';
import type { LoginMethod, ModelLoginProvider, ModelLoginStatus } from '@visor/shared/setup/setup';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { ModelsApp } from '~/server/models/route';
import type { SetupApp } from '~/server/setup/route';
import { MODEL_CATALOGS_KEY } from '~/web/data/query-keys';
import { USAGE_KEY } from '~/web/usage/usage-query';

const MODEL_LOGINS_KEY = ['setup', 'models'] as const;
const setup = hc<SetupApp>('/api').setup;

export const useModelLogins = () =>
  useQuery({
    queryKey: MODEL_LOGINS_KEY,
    queryFn: async ({ client, signal }) => {
      const before = client.getQueryData<ModelLoginStatus>(MODEL_LOGINS_KEY)?.login;
      const status = await call(setup.models.$get(undefined, { init: { signal } }));

      if (before?.status === 'waiting' && status.login?.status === 'done') {
        void client.invalidateQueries({ queryKey: MODEL_CATALOGS_KEY });
      }

      return status;
    },
    refetchInterval: (query) =>
      query.state.data?.login?.status === 'waiting' ? MODEL_LOGIN_POLL_MS : false,
  });

export const useCheckClaudeCode = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const status = await call(setup.models.$get());

      client.setQueryData<ModelLoginStatus>(MODEL_LOGINS_KEY, status);

      return status.providers.some((provider) => provider.configured && signsItselfIn(provider));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: MODEL_CATALOGS_KEY }),
  });
};

const useModelAction = <Input>(send: (input: Input) => Promise<unknown>) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: send,
    onSettled: () => client.invalidateQueries({ queryKey: MODEL_LOGINS_KEY }),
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

export const useCopilotUsageSources = () =>
  useQuery({
    queryKey: COPILOT_USAGE_KEY,
    queryFn: ({ signal }) => call(copilotUsage.$get(undefined, { init: { signal } })),
    staleTime: 0,
  });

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
    onSettled: () => client.invalidateQueries({ queryKey: USAGE_KEY }),
  });
};

export const useCancelModelLogin = () =>
  useModelAction((_: undefined) => call(setup.models.cancel.$post()));

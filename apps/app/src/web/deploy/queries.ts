import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { DEPLOY_LIMITS, DeployEventSchema } from '@visor/shared/cli/deploy';
import type { DeployEvent, DeploySelection } from '@visor/shared/cli/deploy';
import { ErrorSchema } from '@visor/shared/responses';
import { readLines } from '@visor/shared/streams/lines';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { ApiError, call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { DeployApp } from '~/server/deploy/route';

const api = hc<DeployApp>('/api');

const DEPLOY_OPTIONS_KEY = ['deploy', 'options'] as const;
const DEPLOY_RUNS_KEY = ['deploy', 'runs'] as const;
const deployPlanKey = (selection: DeploySelection) => ['deploy', 'plan', selection] as const;

// visor reads the newest tags from GitHub, which change a few times a day.
export const deployOptions = queryOptions({
  queryKey: DEPLOY_OPTIONS_KEY,
  queryFn: ({ signal }) => call(api.deploy.options.$get(undefined, { init: { signal } })),
  staleTime: QUERY_TIMING.deployOptions.fresh,
});

export const deployRunsOptions = queryOptions({
  queryKey: DEPLOY_RUNS_KEY,
  queryFn: ({ signal }) => call(api.deploy.runs.$get(undefined, { init: { signal } })),
  refetchInterval: QUERY_TIMING.deployRuns.every,
});

export const deployPlanOptions = (selection: DeploySelection, complete: boolean) =>
  queryOptions({
    queryKey: deployPlanKey(selection),
    queryFn: () => call(api.deploy.plan.$post({ json: selection })),
    enabled: complete,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: false,
  });

export const dispatchDeploy = async (
  selection: DeploySelection,
  onEvent: (event: DeployEvent) => void,
) => {
  const response = await api.deploy.dispatch.$post({ json: selection });

  if (!response.ok || !response.body) {
    const failure = ErrorSchema.safeParse(await response.json().catch(() => null));

    throw new ApiError(
      failure.success ? failure.data.error : `The deploy couldn’t start (${response.status}).`,
      response.status,
    );
  }

  await readLines(response.body, DEPLOY_LIMITS.line, (line) => {
    const event = DeployEventSchema.safeParse(JSON.parse(line));

    if (event.success) onEvent(event.data);
  });
};

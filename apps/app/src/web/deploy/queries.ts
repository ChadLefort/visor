import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { DeployEventSchema } from '@visor/shared/cli/deploy';
import type { DeployEvent, DeploySelection } from '@visor/shared/cli/deploy';
import { ErrorSchema } from '@visor/shared/responses';
import { ApiError, call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { DeployApp } from '~/server/deploy/route';

const api = hc<DeployApp>('/api');

// visor reads the newest tags from GitHub, which change a few times a day.
export const deployOptions = queryOptions({
  queryKey: ['deploy', 'options'],
  queryFn: ({ signal }) => call(api.deploy.options.$get(undefined, { init: { signal } })),
  staleTime: 5 * 60_000,
});

export const deployRunsOptions = queryOptions({
  queryKey: ['deploy', 'runs'],
  queryFn: ({ signal }) => call(api.deploy.runs.$get(undefined, { init: { signal } })),
  refetchInterval: 30_000,
});

export const deployPlanOptions = (selection: DeploySelection, complete: boolean) =>
  queryOptions({
    queryKey: ['deploy', 'plan', selection],
    queryFn: () => call(api.deploy.plan.$post({ json: selection })),
    enabled: complete,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: false,
  });

/**
 * Starts the deploy and hands over each workflow as visor starts it, then the summary. It answers a
 * line of JSON at a time, so it's read here rather than through the client.
 */
export const dispatchDeploy = async (
  selection: DeploySelection,
  onEvent: (event: DeployEvent) => void,
) => {
  const response = await fetch('/api/deploy/dispatch', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(selection),
  });

  if (!response.ok || !response.body) {
    const failure = ErrorSchema.safeParse(await response.json().catch(() => null));

    throw new ApiError(
      failure.success ? failure.data.error : `The deploy couldn’t start (${response.status}).`,
      response.status,
    );
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = '';

  const deliver = (line: string) => {
    const event = DeployEventSchema.safeParse(line.trim() ? JSON.parse(line) : undefined);

    if (event.success) onEvent(event.data);
  };

  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      buffered += read.value;

      const lines = buffered.split('\n');

      buffered = lines.pop() ?? '';
      lines.forEach(deliver);
    }

    deliver(buffered);
  } finally {
    void reader.cancel().catch(() => {});
  }
};

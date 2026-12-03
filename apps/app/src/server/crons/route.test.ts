import { expect, test } from 'bun:test';

import { mountRoutes } from '~/lib/http/routes.fixture';

import type { CronActions } from './actions';
import { createCronRoutes } from './route';

test('crons answer only POST at their own paths, with no query, before touching a cron', async () => {
  const routes = mountRoutes('/api', createCronRoutes({} as CronActions));

  const answer = async (path: string, method = 'POST') => {
    const response = await routes.request(path, { method, body: method === 'POST' ? '{}' : null });

    return [response.status, ((await response.json()) as { error: string }).error];
  };

  const id = 'cron-01234567-89ab-4def-8123-456789abcdef';

  expect(await answer('/api/crons', 'GET')).toEqual([405, 'Use POST for crons.']);
  expect(await answer(`/api/crons/${id}/run`, 'GET')).toEqual([405, 'Use POST for crons.']);
  expect(await answer('/api/crons/cron-nope/run')).toEqual([404, 'Cron endpoint not found.']);
  expect(await answer(`/api/crons/${id}/rename`)).toEqual([404, 'Cron endpoint not found.']);
  expect(await answer('/api/crons/preview')).toEqual([400, 'Provide a schedule and a time zone.']);
  expect(await answer(`/api/crons/${id}/run?now=1`)).toEqual([
    400,
    'Cron actions take no query parameters.',
  ]);
});

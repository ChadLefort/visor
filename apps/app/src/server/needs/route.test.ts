import { expect, test } from 'bun:test';

import { NeedsSchema } from '@visor/shared/needs-you-rows';

import { mountRoutes } from '@/lib/http/routes.fixture';

import { createNeedsRoutes } from './route';
import type { NeedsService } from './service';

test("passes the client's time zone on, and none for one that can't be a zone", async () => {
  const asked: (string | undefined)[] = [];

  const routes = mountRoutes(
    '/api',
    createNeedsRoutes({
      read: async (timeZone) => {
        asked.push(timeZone);

        return { rows: [], dismissed: [], stale: [], loading: false, revision: '0' };
      },
      shared: async () => [],
      forget: () => {},
    } satisfies NeedsService),
  );

  const answer = await routes.request('/api/needs?timeZone=America%2FNew_York');

  expect(answer.status).toBe(200);
  expect(NeedsSchema.safeParse(await answer.json()).success).toBe(true);
  expect((await routes.request('/api/needs')).status).toBe(200);
  expect((await routes.request(`/api/needs?timeZone=${'A'.repeat(101)}`)).status).toBe(200);
  expect((await routes.request('/api/needs?timeZone=UTC&timeZone=Asia%2FTokyo')).status).toBe(200);
  expect(asked).toEqual(['America/New_York', undefined, undefined, undefined]);
});

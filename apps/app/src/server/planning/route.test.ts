import { expect, mock, test } from 'bun:test';

import type { Context } from '@earendil-works/chord/context';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { FIXTURE_OWNER } from '~/server/runtime/application.fixture';

import { createPlanningRoutes } from './route';

const KEY = 'chat-00000000-0000-4000-8000-000000000000';

test('linked context routes require a current session and runtime-owned conversation scope', async () => {
  let signedIn = true;

  const readPlanning = mock(async (_key: string, _owner: OwnerPrincipal, _context: Context) => ({
    todos: [],
    events: [],
  }));

  const routes = new Hono<ApiEnv>()
    .onError(failure)
    .use(async (c, next) => {
      c.set('session', { owner: FIXTURE_OWNER, sessionId: 'planning-fixture' });
      c.set('authorized', async () => signedIn);
      await next();
    })
    .route('/api', createPlanningRoutes({ readPlanning }));

  signedIn = false;
  expect((await routes.request(`/api/planning/${KEY}`)).status).toBe(401);
  expect(readPlanning).not.toHaveBeenCalled();
  signedIn = true;

  const response = await routes.request(`/api/planning/${KEY}`);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ todos: [], events: [] });
  expect(readPlanning.mock.calls[0]?.[0]).toBe(KEY);
  expect(readPlanning.mock.calls[0]?.[1]).toEqual(FIXTURE_OWNER);
  expect(readPlanning.mock.calls[0]?.[2].abortSignal).toBeInstanceOf(AbortSignal);
  expect((await routes.request(`/api/planning/${KEY}?owner=other`)).status).toBe(400);
  expect((await routes.request('/api/planning/__proto__')).status).toBe(404);
  expect((await routes.request(`/api/planning/${KEY}`, { method: 'POST' })).status).toBe(404);
  expect(readPlanning).toHaveBeenCalledTimes(1);
});

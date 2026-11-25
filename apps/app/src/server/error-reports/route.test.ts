import { expect, test } from 'bun:test';

import { ErrorReportsStatusSchema } from '@visor/shared/error-reports';

import { createErrorReportsRoutes } from './route';

test('the route says what the server decided, in the shape clients read', async () => {
  const routes = createErrorReportsRoutes({
    status: async () => ({ state: 'blocked', variable: 'DO_NOT_TRACK' }),
    origin: undefined,
    close: async () => {},
  });

  const response = await routes.request('/error-reports');

  expect(ErrorReportsStatusSchema.parse(await response.json())).toEqual({
    state: 'blocked',
    variable: 'DO_NOT_TRACK',
  });
});

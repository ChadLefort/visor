import { expect, it } from 'bun:test';

import { timingsLine } from '@visor/shared/build/bench-timings';

import { childMetrics } from './child-timings';
import { ENDPOINT_BUDGETS, ENDPOINT_TIMINGS } from './endpoints';

it('gives each timing its budget', () => {
  const every = Object.keys(ENDPOINT_BUDGETS).map((name) => ({ name, ms: 1.5 }));

  const metrics = childMetrics(
    'endpoint',
    `seeding\n${timingsLine('endpoint', every)}\n`,
    ENDPOINT_TIMINGS,
  );

  expect(metrics).toHaveLength(Object.keys(ENDPOINT_BUDGETS).length);
  expect(metrics.find(({ name }) => name === 'endpoint: clear notice')).toEqual({
    name: 'endpoint: clear notice',
    kind: 'endpoint',
    value: 1.5,
    unit: 'ms',
    budget: ENDPOINT_BUDGETS['clear notice'],
  });
});

import { expect, it } from 'bun:test';

import { ENDPOINT_BUDGETS, ENDPOINT_TIMINGS_LINE, endpointMetrics } from './endpoints';

const output = (timings: { name: string; ms: number }[]) =>
  `seeding\n${ENDPOINT_TIMINGS_LINE}${JSON.stringify(timings)}\n`;

const every = (ms: number) => Object.keys(ENDPOINT_BUDGETS).map((name) => ({ name, ms }));

it('gives each timing its budget', () => {
  const metrics = endpointMetrics(output(every(1.5)));

  expect(metrics).toHaveLength(Object.keys(ENDPOINT_BUDGETS).length);
  expect(metrics.find(({ name }) => name === 'endpoint: clear notice')).toEqual({
    name: 'endpoint: clear notice',
    kind: 'endpoint',
    value: 1.5,
    unit: 'ms',
    budget: ENDPOINT_BUDGETS['clear notice'],
  });
});

it('refuses a timing with no budget, a budget with no timing, and a backend that printed none', () => {
  expect(() => endpointMetrics(output([...every(1), { name: 'unbudgeted', ms: 1 }]))).toThrow(
    'unbudgeted has no budget',
  );
  expect(() => endpointMetrics(output(every(1).slice(1)))).toThrow('No timing for the budgeted');
  expect(() => endpointMetrics('the backend crashed')).toThrow('printed no timings');
});

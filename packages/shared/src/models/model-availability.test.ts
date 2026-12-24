import { expect, test } from 'bun:test';

import { ModelAvailabilitySchema, unavailableModel } from './model-availability';
import fixtures from './model-availability.fixtures.json';

const { marks } = ModelAvailabilitySchema.parse({ marks: fixtures.marks, fallbacks: [] });

test.each(fixtures.cases)('$name', ({ model, runnable, unavailable }) => {
  const [provider = '', modelId = ''] = model.split('/');

  const found: unknown = unavailableModel({ provider, modelId }, marks, runnable ?? undefined);

  expect(found ?? null).toEqual(unavailable);
});

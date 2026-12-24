import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { ModelMarkSchema, unavailableModel } from './model-availability';
import fixtures from './model-availability.fixtures.json';

const marks = z.array(ModelMarkSchema).parse(fixtures.marks);

test.each(fixtures.cases)('$name', ({ model, runnable, unavailable }) => {
  const [provider = '', modelId = ''] = model.split('/');

  const found: unknown = unavailableModel({ provider, modelId }, marks, runnable ?? undefined);

  expect(found ?? null).toEqual(unavailable);
});

import { expect, test } from 'bun:test';

import { ModelReferenceSchema, parseModelReferenceParts } from './model-preferences';
import fixture from './model-reference.fixtures.json';

test('ModelReferenceSchema and parseModelReferenceParts agree on the shared fixture', () => {
  for (const entry of fixture.valid) {
    expect(ModelReferenceSchema.safeParse(entry.raw).success).toBe(true);
    expect(parseModelReferenceParts(entry.raw)).toEqual({
      provider: entry.provider,
      modelId: entry.modelId,
    });
  }

  for (const raw of fixture.invalid) {
    expect(ModelReferenceSchema.safeParse(raw).success).toBe(false);
    expect(parseModelReferenceParts(raw)).toBeUndefined();
  }
});

import { expect, test } from 'bun:test';

import { PaneRefusalSchema } from './browser-pane-refusal';

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

test('a refusal names a known reason and nothing else', () => {
  expect(accepts(PaneRefusalSchema, { code: 'pane-missing' })).toBe(true);
  expect(accepts(PaneRefusalSchema, { code: 'refused', reason: 'stale' })).toBe(true);
  expect(accepts(PaneRefusalSchema, { code: 'refused', reason: 'Signed in as someone' })).toBe(
    false,
  );
  expect(accepts(PaneRefusalSchema, { code: 'refused' })).toBe(false);
  expect(accepts(PaneRefusalSchema, { code: 'teapot' })).toBe(false);
});

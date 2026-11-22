import { expect, test } from 'bun:test';

import { PANE_CHECK_WAIT_MS, PANE_SEEN_KEEP_MS, PaneSeenSchema } from './browser-pane-check';

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

const LINKED = 'persist:visor-linked-0123456789abcdef-fedcba9876543210';

test('a host report needs a well formed nonce and a bounded partition', () => {
  const seen = { nonce: '0123456789abcdef0123456789abcdef', view: 3, partition: LINKED };

  expect(accepts(PaneSeenSchema, seen)).toBe(true);
  expect(accepts(PaneSeenSchema, { ...seen, partition: null })).toBe(true);
  expect(accepts(PaneSeenSchema, { ...seen, nonce: seen.nonce.slice(1) })).toBe(false);
  expect(accepts(PaneSeenSchema, { ...seen, nonce: seen.nonce.toUpperCase() })).toBe(false);
  expect(accepts(PaneSeenSchema, { ...seen, view: -1 })).toBe(false);
  expect(accepts(PaneSeenSchema, { ...seen, partition: 'p'.repeat(201) })).toBe(false);
  expect(PANE_SEEN_KEEP_MS).toBeGreaterThan(PANE_CHECK_WAIT_MS);
});

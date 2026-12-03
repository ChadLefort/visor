import { expect, test } from 'bun:test';

import { paneCheckNonce, paneCheckUrl, PaneSeenSchema } from './browser-pane-check';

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
});

test("a check address names its nonce only under the origin it's read for", () => {
  const origin = 'http://127.0.0.1:3141';
  const nonce = '0123456789abcdef0123456789abcdef';

  expect(paneCheckNonce(paneCheckUrl(origin, nonce), origin)).toBe(nonce);
  expect(paneCheckNonce(paneCheckUrl(origin, nonce), 'http://127.0.0.1:3142')).toBeUndefined();
  expect(paneCheckNonce(paneCheckUrl(origin, nonce.slice(1)), origin)).toBeUndefined();
  expect(paneCheckNonce(`${paneCheckUrl(origin, nonce)}/more`, origin)).toBeUndefined();
  expect(paneCheckNonce(`${origin}/api/other/${nonce}`, origin)).toBeUndefined();
  expect(paneCheckNonce('not a url', origin)).toBeUndefined();
});

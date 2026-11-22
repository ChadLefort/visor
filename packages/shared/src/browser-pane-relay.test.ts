import { expect, test } from 'bun:test';

import {
  BrowserPartitionSchema,
  LINKED_PARTITION,
  PANE_CHECK_WAIT_MS,
  PANE_OPERATIONS,
  PANE_SEEN_KEEP_MS,
  PaneRefusalSchema,
  PaneSeenSchema,
} from './browser-pane-relay';

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

const LINKED = 'persist:visor-linked-0123456789abcdef-fedcba9876543210';

test('requests turn down names that could reach past their own chat or screen', () => {
  const { navigate, click, state } = PANE_OPERATIONS;
  const valid = { conversation: 'chat_1-a', screen: 'page-2', url: 'https://example.com/' };

  expect(accepts(navigate.request, valid)).toBe(true);
  expect(accepts(navigate.request, { ...valid, screen: 'page/2' })).toBe(false);
  expect(accepts(navigate.request, { ...valid, conversation: 'chat:1' })).toBe(false);
  expect(
    accepts(navigate.request, { ...valid, url: 'https://example.com/' + 'a'.repeat(8192) }),
  ).toBe(false);
  expect(accepts(click.request, { ...valid, node: 'e12' })).toBe(true);

  for (const node of ['12', 'e', 'e1a', 'x12', 'e' + '1'.repeat(19)])
    expect(accepts(click.request, { ...valid, node })).toBe(false);

  const conversations = Array.from({ length: 50 }, (_, index) => `chat-${index}`);

  expect(accepts(state.request, { conversations })).toBe(true);
  expect(accepts(state.request, { conversations: [...conversations, 'chat-50'] })).toBe(false);
});

test('a pane reply carries only a partition a page could have been made with', () => {
  const browser = {
    id: 'b',
    url: 'https://example.com/',
    tabs: [],
    active: 't',
    partition: LINKED,
  };

  expect(accepts(PANE_OPERATIONS.open.response, { browser })).toBe(true);
  expect(
    accepts(PANE_OPERATIONS.open.response, { browser: { ...browser, partition: 'persist:other' } }),
  ).toBe(false);
});

test('linked partitions are the only names LINKED_PARTITION matches', () => {
  expect(LINKED_PARTITION.exec(LINKED)?.slice(1)).toEqual(['0123456789abcdef', 'fedcba9876543210']);
  expect(accepts(BrowserPartitionSchema, LINKED)).toBe(true);

  for (const name of [
    'persist:visor-_general',
    'persist:visor-_project-0123456789abcdef',
    'persist:visor-linked',
    'persist:visor-ap-1234',
    'persist:visor-linked-0123456789ABCDEF-fedcba9876543210',
    `${LINKED}0`,
  ])
    expect(LINKED_PARTITION.test(name)).toBe(false);
});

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

test('a refusal names a known reason and nothing else', () => {
  expect(accepts(PaneRefusalSchema, { code: 'pane-missing' })).toBe(true);
  expect(accepts(PaneRefusalSchema, { code: 'refused', reason: 'stale' })).toBe(true);
  expect(accepts(PaneRefusalSchema, { code: 'refused', reason: 'Signed in as someone' })).toBe(
    false,
  );
  expect(accepts(PaneRefusalSchema, { code: 'refused' })).toBe(false);
  expect(accepts(PaneRefusalSchema, { code: 'teapot' })).toBe(false);
});

test('a screenshot is the type it says it is, PNG or JPEG', () => {
  const { response } = PANE_OPERATIONS.screenshot;
  const png = { image: `iVBORw0KGgo${'A'.repeat(29)}`, mimeType: 'image/png', width: 1, height: 1 };
  const jpeg = { ...png, image: `/9j/${'A'.repeat(36)}`, mimeType: 'image/jpeg' };

  expect(accepts(response, png)).toBe(true);
  expect(accepts(response, jpeg)).toBe(true);
  expect(accepts(response, { ...png, mimeType: 'image/jpeg' })).toBe(false);
  expect(accepts(response, { ...jpeg, mimeType: 'image/png' })).toBe(false);
  expect(accepts(response, { ...png, mimeType: 'image/webp' })).toBe(false);
  expect(accepts(response, { ...jpeg, image: `/9j/${'A'.repeat(1_280_000)}` })).toBe(false);
});

import { expect, test } from 'bun:test';

import { PANE_OPERATIONS } from './pane-relay';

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
  expect(accepts(click.request, { ...valid, node: 'button "Save"' })).toBe(true);
  expect(accepts(click.request, { ...valid, node: '' })).toBe(false);
  expect(accepts(click.request, { ...valid, node: 'a'.repeat(401) })).toBe(false);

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
  expect(
    accepts(PANE_OPERATIONS.open.response, {
      browser: { ...browser, partition: 'persist:visor-_general' },
    }),
  ).toBe(false);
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

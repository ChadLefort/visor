import { expect, it } from 'bun:test';

import { isSafeNext, LinkSyncChoiceSchema, LinkViewSchema } from './link';

it('takes only a short page of this app as the place to land', () => {
  expect(isSafeNext('/')).toBe(true);
  expect(isSafeNext('/chats/PI-12_a')).toBe(true);
  expect(isSafeNext(`/${'a'.repeat(298)}`)).toBe(true);
  expect(isSafeNext(`/${'a'.repeat(299)}`)).toBe(false);
  expect(isSafeNext('')).toBe(false);
  expect(isSafeNext('//evil.example')).toBe(false);
  expect(isSafeNext('https://evil.example')).toBe(false);
  expect(isSafeNext('/chats?x=1')).toBe(false);
  expect(isSafeNext('/a/../b')).toBe(false);
});

it('turns sync on or off only for a yes or no, leaving out what isn’t named', () => {
  expect(LinkSyncChoiceSchema.parse({ todos: true })).toEqual({ todos: true });
  expect(LinkSyncChoiceSchema.parse({})).toEqual({});
  expect(LinkSyncChoiceSchema.safeParse({ todos: 'yes' }).success).toBe(false);
  expect(LinkSyncChoiceSchema.safeParse({ calendar: null }).success).toBe(false);
});

it('a linked view always says what the group syncs', () => {
  const view = {
    linked: true,
    self: 'https://a.example',
    master: 'https://a.example',
    members: [],
  };

  expect(LinkViewSchema.safeParse(view).success).toBe(false);
  expect(
    LinkViewSchema.safeParse({ ...view, sync: { todos: false, calendar: true } }).success,
  ).toBe(true);
});

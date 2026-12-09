import { expect, it } from 'bun:test';

import { hashKey } from '~/server/auth/key-hash';
import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createHomepageService, homepageStatus } from './service';

const now = new Date('2026-10-25T15:00:00');
const today = new Date('2026-10-25T09:00:00').toISOString();
const yesterday = new Date('2026-10-24T09:00:00').toISOString();

const items = [
  { kind: 'coding', status: 'running', createdAt: yesterday },
  { kind: 'coding', status: 'approval', createdAt: yesterday },
  { kind: 'general', status: 'blocked', createdAt: yesterday },
  { kind: 'coding', status: 'completed', createdAt: yesterday },
  { kind: 'chat', status: 'running', createdAt: today },
  { kind: 'chat', status: 'waiting', createdAt: today },
  { kind: 'chat', status: 'waiting', createdAt: yesterday },
  { kind: 'chat', status: 'waiting', question: 'Force push now?', createdAt: yesterday },
] as const;

it("counts what's working, what needs the owner, open tickets and today's chats", () => {
  expect(homepageStatus({ items: [...items], started: [...items] }, now)).toEqual({
    working: 2,
    needsYou: 3,
    tickets: 3,
    chatsToday: 2,
  });
});

it('answers only the latest key, keeps just its hash and goes quiet once turned off', async () => {
  const rows = createMemorySecretRows();

  const homepage = createHomepageService({
    row: rows('homepage'),
    items: async () => [...items],
    started: async () => [...items],
  });

  expect(await homepage.settings()).toEqual({
    keySet: false,
    connection: { state: 'off', text: 'Not set up' },
  });
  expect(await homepage.status('Bearer vsh_anything')).toBeUndefined();

  const { key: first } = await homepage.createKey();
  const { key } = await homepage.createKey();

  expect(JSON.stringify(await rows('homepage').read())).not.toContain(key);
  expect(await homepage.settings()).toEqual({
    keySet: true,
    connection: { state: 'on', text: 'Widget is on' },
  });
  expect(await homepage.status(`Bearer ${first}`)).toBeUndefined();
  expect(await homepage.status(key)).toBeUndefined();
  expect(await homepage.status(`Bearer ${key}`)).toMatchObject({ working: 2 });

  expect(await homepage.removeKey()).toEqual({
    keySet: false,
    connection: { state: 'off', text: 'Not set up' },
  });
  expect(await homepage.status(`Bearer ${key}`)).toBeUndefined();
});

it('makes vsh_ keys and still answers a key saved before the prefix changed', async () => {
  const rows = createMemorySecretRows();

  const homepage = createHomepageService({
    row: rows('homepage'),
    items: async () => [...items],
    started: async () => [...items],
  });

  expect((await homepage.createKey()).key).toStartWith('vsh_');

  // Keys are checked by their hash alone, so a widget keeps the key it was given.
  await rows('homepage').write({ keyHash: hashKey('pdh_saved-widget-key') });
  expect(await homepage.status('Bearer pdh_saved-widget-key')).toMatchObject({ working: 2 });
});

it('counts what Needs you counts: decisions, waiting stages and unread answers, not a chat that answered', () => {
  const quiet = [
    { kind: 'coding', status: 'waiting', createdAt: today },
    { kind: 'general', status: 'waiting', createdAt: today },
    { kind: 'chat', status: 'waiting', createdAt: today },
    { kind: 'chat', status: 'waiting', unseenCompletion: true, createdAt: today },
    { kind: 'chat', status: 'approval', createdAt: today },
    { kind: 'coding', status: 'blocked', createdAt: today },
    { kind: 'coding', status: 'stopped', createdAt: today },
  ] as const;

  expect(homepageStatus({ items: [...quiet], started: [...quiet] }, now)).toEqual({
    working: 0,
    needsYou: 5,
    tickets: 3,
    chatsToday: 3,
  });
});

it("leaves archived work out of what's working and needing the owner, but not out of today's chats", () => {
  const archivedAt = today;
  const open = [{ kind: 'chat', status: 'waiting', createdAt: today }] as const;

  const archived = [
    { kind: 'coding', status: 'approval', createdAt: today, archivedAt },
    { kind: 'chat', status: 'running', createdAt: today, archivedAt },
  ] as const;

  const started = [...open, ...archived];
  const expected = { working: 0, needsYou: 0, tickets: 0, chatsToday: 2 };

  expect(homepageStatus({ items: [...open, ...archived], started }, now)).toEqual(expected);
  expect(homepageStatus({ items: [...open], started }, now)).toEqual(expected);
});

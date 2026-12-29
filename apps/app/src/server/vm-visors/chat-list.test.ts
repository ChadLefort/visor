import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { outsideFixture } from '~/server/vm-outside/outside.fixture';

import { createVmChatList } from './chat-list';

const VM = '/work/shop';
const KEPT = 'chat-00000000-0000-4000-8000-000000000001';
const REMOVED = 'chat-00000000-0000-4000-8000-000000000002';

const profiles: string[] = [];

afterEach(async () => {
  for (const profile of profiles.splice(0)) await rm(profile, { recursive: true, force: true });
});

const open = async (movedOn: (key: string) => void = () => {}) => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-chat-list-'));

  profiles.push(profile);

  return createVmChatList({
    profile,
    ownKeys: async () => new Set(),
    outside: outsideFixture(),
    changed: () => {},
    served: () => {},
    forgotten: async () => {},
    movedOn,
  });
};

it('keeps a removed chat away when the VM listed it just before', async () => {
  const list = await open();
  const tickets = [KEPT, REMOVED].map((key) => ({ ...generalTicket, key, kind: 'chat' as const }));

  await list.keep(VM, tickets);

  const keeping = list.keep(
    VM,
    tickets.map((ticket) => ({ ...ticket, summary: 'Said more' })),
  );

  await list.forget([REMOVED]);
  await keeping;

  expect(await list.all()).toMatchObject([{ key: KEPT, summary: 'Said more' }]);
});

it('keeps only so many chats of one VM, and still updates those', async () => {
  const list = await open();

  const listed = Array.from({ length: 5001 }, (_, index) => ({
    ...generalTicket,
    key: `chat-00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`,
    kind: 'chat' as const,
  }));

  await list.keep(VM, listed);
  await list.keep(
    VM,
    listed.map((ticket) => ({ ...ticket, summary: 'Said more' })),
  );

  const kept = await list.all();

  expect(kept).toHaveLength(5000);
  expect(kept.every(({ summary }) => summary === 'Said more')).toBe(true);
});

it('says when work moved on to another stage or finished, and not when it first comes', async () => {
  const moved: string[] = [];
  const list = await open((key) => moved.push(key));
  const ticket = { ...generalTicket, key: KEPT, stage: 'research', status: 'running' as const };

  await list.keep(VM, [ticket]);
  await list.keep(VM, [{ ...ticket, summary: 'Another title' }]);
  await list.keep(VM, [{ ...ticket, status: 'waiting' }]);
  expect(moved).toEqual([]);

  await list.keep(VM, [{ ...ticket, stage: 'implement' }]);
  await list.keep(VM, [{ ...ticket, stage: 'implement', status: 'completed' }]);
  expect(moved).toEqual([KEPT, KEPT]);
});

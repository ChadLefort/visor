import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { parsePinInput, setPin } from '~/server/pins/pins';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-pins-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
};

test('pins keep the order they were made in, pinning again keeps a place, and removed items drop out', async () => {
  const app = await openApp();
  const first = await app.chats.createChat({ content: 'First.', mode: 'folder' }, OWNER);
  const second = await app.chats.createChat({ content: 'Second.', mode: 'folder' }, OWNER);

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'A ticket', description: '' });
  await setPin(app.pins, { pin: { kind: 'item', key: second.key }, pinned: true });
  await setPin(app.pins, { pin: { kind: 'item', key: 'PROJ-1' }, pinned: true });
  await setPin(app.pins, { pin: { kind: 'item', key: first.key }, pinned: true });

  const pins = await setPin(app.pins, { pin: { kind: 'item', key: second.key }, pinned: true });

  expect(pins).toEqual([
    { kind: 'item', key: second.key },
    { kind: 'item', key: 'PROJ-1' },
    { kind: 'item', key: first.key },
  ]);

  await app.chats.remove(first.key);

  expect((await app.dashboard()).pins).toEqual([
    { kind: 'item', key: second.key },
    { kind: 'item', key: 'PROJ-1' },
  ]);

  // What pinning answers matches the dashboard, so the sidebar never counts a removed chat.
  expect(await setPin(app.pins, { pin: { kind: 'item', key: 'PROJ-1' }, pinned: false })).toEqual([
    { kind: 'item', key: second.key },
  ]);
});

test("a pin needs something that's there and a clear choice", async () => {
  const app = await openApp();

  await expect(
    setPin(app.pins, { pin: { kind: 'item', key: 'gone' }, pinned: true }),
  ).rejects.toThrow('is gone');
  await expect(
    setPin(app.pins, { pin: { kind: 'project', path: '/nowhere' }, pinned: true }),
  ).rejects.toThrow('is gone');
  expect(() => parsePinInput({ pin: { kind: 'item' }, pinned: true })).toThrow('Provide');
  expect(() => parsePinInput({ pin: { kind: 'item', key: 'PROJ-1' } })).toThrow('Provide');
  expect(await setPin(app.pins, { pin: { kind: 'item', key: 'gone' }, pinned: false })).toEqual([]);
});

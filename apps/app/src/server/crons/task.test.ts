import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, defineExtension, Harness } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { eventually } from '@visor/testing/eventually.fixture';

import { requireModelForVm } from '~/server/vm-models/offers';

import { createCronActions } from './actions';
import { createCronTask } from './task';
import type { StartCronChat } from './task';

const HOUR = 60 * 60_000;
const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

it('drops the chat of a run that was cut off once the run is missed', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-cron-task-'));
  const started: string[] = [];
  const dropped: string[] = [];
  let ahead = 0;

  cleanup.push(() => rm(profile, { recursive: true, force: true }));

  const now = () => Date.now() + ahead;

  const startChat: StartCronChat = async (_cron, chat, { signal }) => {
    started.push(chat);

    await new Promise<void>((resolve) => {
      signal?.addEventListener('abort', () => resolve(), { once: true });
    });
    signal?.throwIfAborted();

    return { status: 'started' };
  };

  const open = async () => {
    const task = createCronTask({
      startChat,
      dropChat: async (chat) => void dropped.push(chat),
      gate: async () => undefined,
      chatState: async () => undefined,
    });

    const registry = createRegistry();

    registry.install(defineExtension({ name: 'fixture.crons', tasks: [task] }));

    const harness = await Harness.open(
      await openNodeSqliteStorage(join(profile, 'state.sqlite')),
      { registry, models: createModels(), now },
      context,
    );

    const root = await harness.root(context);

    const crons = createCronActions({
      requireModelForVm: (model) =>
        requireModelForVm({ whenLoaded: async () => {}, fromPackage: () => false }, model),
      harness: () => harness,
      root: () => root,
      task,
      startChat,
      owner: { id: 'owner', username: 'owner', name: 'Owner' },
      context,
      now,
      chatState: async () => undefined,
      gate: async () => undefined,
      scripts: { list: async () => [] },
    });

    return { harness, crons };
  };

  const first = await open();

  await first.crons.createCron({
    name: 'Mail',
    prompt: 'Read the mail.',
    schedule: { kind: 'interval', every: 1, unit: 'hours' },
    timeZone: 'UTC',
    enabled: true,
  });

  ahead = HOUR;
  first.harness.resume();
  await eventually(() => started.length === 1);
  await first.harness.close(context);
  ahead = 24 * HOUR;

  const second = await open();

  cleanup.push(() => second.harness.close(context));

  second.harness.resume();

  const [run] = await eventually(async () => {
    const runs = (await second.crons.listCrons())[0]?.runs ?? [];

    return runs.length ? runs : undefined;
  });

  expect(run?.status).toBe('missed');
  expect(dropped).toEqual(started);
});

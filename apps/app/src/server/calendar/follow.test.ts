import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

import { createLinkedRecords } from '~/server/planning/linked-records';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { movedRun } from './follow';
import { followMovedEvents } from './runtime';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const timed = (start: string, end: string) => ({
  kind: 'timed' as const,
  start,
  end,
  timeZone: 'America/Chicago',
});

test('a run keeps its place beside an event that moves, by days or by the minute', () => {
  const before = timed('2030-03-09T15:00:00.000Z', '2030-03-09T16:00:00.000Z');
  const after = timed('2030-03-10T14:00:00.000Z', '2030-03-10T15:00:00.000Z');

  expect(movedRun('2030-03-09T08:30', 'America/Chicago', before, after)).toBe('2030-03-10T08:30');
  expect(movedRun('2030-03-09T08:30', 'America/Chicago', before, before)).toBeUndefined();
  expect(
    movedRun(
      '2030-04-14T17:00',
      'UTC',
      { kind: 'all-day', startDate: '2030-04-15', endDate: '2030-04-16' },
      { kind: 'all-day', startDate: '2030-04-18', endDate: '2030-04-19' },
    ),
  ).toBe('2030-04-17T17:00');
  expect(
    movedRun('2030-04-14T17:00', 'UTC', before, {
      kind: 'all-day',
      startDate: '2030-04-18',
      endDate: '2030-04-19',
    }),
  ).toBeUndefined();
});

test('rescheduling an event moves the agent scheduled once from it, and nothing else', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-follow-'));
  const { options } = createFixtureModels();

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const input = {
    title: 'Release review',
    body: '',
    time: timed('2030-04-15T15:00:00.000Z', '2030-04-15T16:00:00.000Z'),
  };

  const event = await app.calendar.createCalendarEvent(input, OWNER);

  const schedule = (name: string, eventIds?: string[]) =>
    app.crons.createCron(
      {
        name,
        prompt: 'Prepare the agenda.',
        schedule: { kind: 'once', at: '2030-04-15T09:30' },
        timeZone: 'America/Chicago',
        enabled: false,
        ...(eventIds ? { context: { eventIds } } : {}),
      },
      OWNER,
    );

  const linked = await schedule('Before the review', [event.id]);
  const other = await schedule('Unrelated');

  await app.calendar.editCalendarEvent(
    event.id,
    {
      ...input,
      time: timed('2030-04-16T17:00:00.000Z', '2030-04-16T18:00:00.000Z'),
      revision: 0,
    },
    OWNER,
  );

  const crons = await app.crons.listCrons();

  expect(crons.find((cron) => cron.id === linked.id)?.schedule).toEqual({
    kind: 'once',
    at: '2030-04-16T11:30',
  });
  expect(crons.find((cron) => cron.id === other.id)?.schedule).toEqual({
    kind: 'once',
    at: '2030-04-15T09:30',
  });
});

test('an event move rolls back every schedule and the event if one run cannot move', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-follow-atomic-'));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    now: () => Date.parse('2030-04-15T00:00:00.000Z'),
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const input = {
    title: 'Release',
    body: '',
    time: timed('2030-04-20T15:00:00.000Z', '2030-04-20T16:00:00.000Z'),
  };

  const event = await app.calendar.createCalendarEvent(input, OWNER);

  for (const at of ['2030-04-19T01:00', '2030-04-15T01:00']) {
    await app.crons.createCron(
      {
        name: at,
        prompt: 'Prepare.',
        enabled: true,
        timeZone: 'UTC',
        schedule: { kind: 'once', at },
        context: { eventIds: [event.id] },
      },
      OWNER,
    );
  }

  const before = await app.crons.listCrons();

  await expect(
    app.calendar.editCalendarEvent(
      event.id,
      {
        ...input,
        revision: event.revision,
        time: timed('2030-04-19T15:00:00.000Z', '2030-04-19T16:00:00.000Z'),
      },
      OWNER,
    ),
  ).rejects.toThrow('would land in the past');
  expect(await app.calendar.getCalendarEvent(event.id, OWNER)).toEqual(event);
  expect(await app.crons.listCrons()).toEqual(before);
});

test('a synced event move is kept, with the run it would put in the past left where it was', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-follow-synced-'));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    now: () => Date.parse('2030-04-15T00:00:00.000Z'),
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const event = await app.calendar.createCalendarEvent(
    {
      title: 'Release',
      body: '',
      time: timed('2030-04-20T15:00:00.000Z', '2030-04-20T16:00:00.000Z'),
    },
    OWNER,
  );

  for (const at of ['2030-04-19T01:00', '2030-04-15T01:00']) {
    await app.crons.createCron(
      {
        name: at,
        prompt: 'Prepare.',
        enabled: true,
        timeZone: 'UTC',
        schedule: { kind: 'once', at },
        context: { eventIds: [event.id] },
      },
      OWNER,
    );
  }

  const [, tooSoon] = await app.crons.listCrons();
  const updatedAt = '2030-04-15T00:01:00.000Z';

  const moved = {
    ...event,
    time: timed('2030-04-19T15:00:00.000Z', '2030-04-19T16:00:00.000Z'),
    updatedAt,
  };

  const added = { ...event, id: `event-${crypto.randomUUID()}`, title: 'Retro', updatedAt };

  const records = createLinkedRecords({
    harness: () => app.harness,
    root: () => app.root,
    context: BACKGROUND_CONTEXT,
    owner: OWNER,
    onMoved: followMovedEvents(app.crons, 'keep'),
  });

  expect(
    await records.events.write(
      [moved, added].map((value) => ({ id: value.id, at: Date.parse(updatedAt), value })),
      'https://studio.example',
    ),
  ).toEqual([]);
  expect((await app.calendar.getCalendarEvent(event.id, OWNER)).time).toEqual(moved.time);
  expect((await app.calendar.getCalendarEvent(added.id, OWNER)).title).toBe('Retro');

  const [followed, kept] = await app.crons.listCrons();

  expect(followed?.schedule).toEqual({ kind: 'once', at: '2030-04-18T01:00' });
  expect(kept).toEqual(tooSoon);
});

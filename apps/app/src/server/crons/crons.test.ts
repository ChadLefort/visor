import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { UsageDoc } from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Cron, CronInput } from '@visor/shared/crons/crons';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { eventually } from '@visor/testing/eventually.fixture';

import { setArchived } from '~/server/archive/archive';
import { CronsDoc, parseCronEdit, parseCronInput, parseEnabled } from '~/server/crons/documents';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import type { Config } from '~/server/runtime/config';
import { loadConfig } from '~/server/runtime/config.fixture';
import { crashTask, cutOffTask } from '~/server/runtime/revive.fixture';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openCronApp = async ({ settings }: { settings?: Partial<Config> } = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-crons-'));
  const { options } = createFixtureModels();
  const clock = { offset: 0 };

  const config = {
    ...loadConfig({}),
    ...settings,
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    now: () => Date.now() + clock.offset,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, clock, root };
};

const dailyAt = (due: Date, input: Partial<CronInput>): CronInput => ({
  name: 'Morning briefing',
  prompt: 'Summarize the day.',
  schedule: {
    kind: 'weekly',
    days: [0, 1, 2, 3, 4, 5, 6],
    times: [due.toISOString().slice(11, 16)],
  },
  timeZone: 'UTC',
  enabled: true,
  ...input,
});

const dueSoon = (clock: { offset: number }, input: Partial<CronInput> = {}): CronInput => {
  const due = new Date(Math.ceil((Date.now() + 2 * MINUTE) / MINUTE) * MINUTE);

  clock.offset = due.getTime() - Date.now() - MINUTE;

  return dailyAt(due, input);
};

/**
 * Moves the app's clock to a cron's next run, or `late` past it, and wakes the scheduler. The cron's
 * task may already be asleep on a timer it set by the earlier clock, which moving the clock alone
 * doesn't shorten.
 */
const comeDue = (app: CronApp, clock: { offset: number }, cron: Cron, late = 0) => {
  clock.offset = Date.parse(cron.nextRunAt ?? '') + late - Date.now();
  app.harness.resume();
};

const addScript = async (root: string, name: string) => {
  await mkdir(join(root, 'scripts'), { recursive: true });
  await writeFile(join(root, 'scripts', name), '');
};

const waitingTask = async (app: CronApp, id: string) => {
  const task = (await app.harness.snapshot(CronsDoc, app.root.id, BACKGROUND_CONTEXT))?.crons[id]
    ?.task;

  if (!task) throw new Error('The cron has no task.');

  return task;
};

const waitFor = (read: () => Promise<Dashboard>, done: (dashboard: Dashboard) => boolean) =>
  eventually(
    async () => {
      const dashboard = await read();

      return done(dashboard) ? dashboard : undefined;
    },
    { interval: 50, message: 'Timed out waiting for the cron.' },
  );

const cronIn = (dashboard: Dashboard, id: string) =>
  dashboard.crons?.find((cron) => cron.id === id) as Cron;

describe('cron schedule', () => {
  test('a schedule previews its next three runs from the app clock, and none once a one-off has passed', async () => {
    const { app, clock } = await openCronApp();

    clock.offset = Date.parse('2030-04-15T08:30:00.000Z') - Date.now();

    expect(
      app.crons.previewCron({
        schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
        timeZone: 'America/New_York',
      }),
    ).toEqual(['2030-04-15T13:00:00.000Z', '2030-04-22T13:00:00.000Z', '2030-04-29T13:00:00.000Z']);
    expect(
      app.crons.previewCron({
        schedule: { kind: 'once', at: '2030-04-15T08:00' },
        timeZone: 'UTC',
      }),
    ).toEqual([]);
  });

  test('a cron starts a chat when it comes due and waits for the next run', async () => {
    const { app, clock } = await openCronApp();
    const cron = await app.crons.createCron(dueSoon(clock));
    const due = Date.parse(cron.nextRunAt ?? '');

    comeDue(app, clock, cron);

    const dashboard = await waitFor(app.dashboard, (value) =>
      Boolean(cronIn(value, cron.id).runs.length),
    );

    const [run] = cronIn(dashboard, cron.id).runs;

    expect(run).toMatchObject({ at: new Date(due).toISOString(), status: 'started' });
    expect(await runChat(app, run?.chat)).toMatchObject({
      summary: 'Morning briefing',
      origin: 'cron',
    });
    expect(cronIn(dashboard, cron.id).nextRunAt).toBe(new Date(due + 24 * HOUR).toISOString());
    expect(cronIn(dashboard, cron.id).summary).toStartWith('Every day at ');
  });

  test('switching a cron off cancels the run it was waiting for', async () => {
    const { app, clock } = await openCronApp();
    const cron = await app.crons.createCron(dueSoon(clock));
    const waiting = await waitingTask(app, cron.id);
    const off = await app.crons.setCronEnabled(cron.id, { enabled: false });

    comeDue(app, clock, cron);
    await eventually(async () =>
      (await app.harness.getTask(waiting, BACKGROUND_CONTEXT))?.state.status === 'terminal'
        ? true
        : undefined,
    );

    expect(off.nextRunAt).toBeUndefined();
    expect(cronIn(await app.dashboard(), cron.id).runs).toEqual([]);
  });

  test('a run the app wakes up too late for is recorded as missed', async () => {
    const { app, clock } = await openCronApp();
    const cron = await app.crons.createCron(dueSoon(clock));

    comeDue(app, clock, cron, 2 * HOUR);

    const dashboard = await waitFor(app.dashboard, (value) =>
      Boolean(cronIn(value, cron.id).runs.length),
    );

    expect(cronIn(dashboard, cron.id).runs[0]?.status).toBe('missed');
    expect(dashboard.chats).toEqual([]);
  });

  for (const [when, cut] of [
    ['before', cutOffTask],
    ['during', crashTask],
  ] as const) {
    test(`a cron is scheduled again when its task is cut off ${when} a restart`, async () => {
      const root = await mkdtemp(join(tmpdir(), 'visor-crons-'));

      const config = {
        ...loadConfig({}),
        jiraProjects: { PROJ: [root] },
        database: join(root, 'state.sqlite'),
      };

      const open = () =>
        openFixtureApplication({ config, modelOptions: createFixtureModels().options });

      cleanup.push(() => rm(root, { recursive: true, force: true }));

      const first = await open();
      const cron = await first.crons.createCron(dueSoon({ offset: 0 }));

      const taskOf = async (app: typeof first) =>
        (await app.harness.snapshot(CronsDoc, app.root.id, BACKGROUND_CONTEXT))?.crons[cron.id]
          ?.task;

      const ended = await taskOf(first);

      if (!ended) throw new Error('The cron has no task.');

      await first.close();
      await cut(config.database, ended);

      const second = await open();

      cleanup.push(() => second.close());

      const revived = await eventually(async () => {
        const task = await taskOf(second);

        return task === ended ? undefined : task;
      });

      expect((await second.harness.getTask(ended, BACKGROUND_CONTEXT))?.state.status).toBe(
        'terminal',
      );
      expect((await second.harness.getTask(revived, BACKGROUND_CONTEXT))?.state.status).not.toBe(
        'terminal',
      );
      expect(cronIn(await second.dashboard(), cron.id).nextRunAt).toBe(cron.nextRunAt);
    });
  }
});

type CronApp = Awaited<ReturnType<typeof openCronApp>>['app'];

const runChat = async (app: CronApp, key: string | undefined) =>
  (await app.dashboard()).chats?.find((chat) => chat.key === key) ??
  (await app.archived({ keys: [key ?? ''], limit: 1 })).items[0];

const waitForChat = (
  app: CronApp,
  key: string | undefined,
  done: (chat: Ticket) => boolean,
  message: string,
) =>
  eventually(
    async () => {
      const chat = await runChat(app, key);

      return chat && done(chat) ? chat : undefined;
    },
    { interval: 50, message },
  );

const answered = (app: CronApp, key: string | undefined) =>
  waitForChat(
    app,
    key,
    (chat) => Boolean(chat.completion) && chat.status !== 'running',
    'Timed out waiting for the cron.',
  );

const archivedRun = (app: CronApp, key: string | undefined) =>
  waitForChat(
    app,
    key,
    (chat) => Boolean(chat.archivedAt) && chat.status !== 'running',
    "Timed out waiting for the run's chat to archive.",
  );

describe('chats a cron continues', () => {
  test("runs on one day continue that day's chat, and a new day starts a new one", async () => {
    const { app, clock } = await openCronApp();
    const cron = await app.crons.createCron(dueSoon(clock, { reuseChat: 'today' }));

    comeDue(app, clock, cron);

    const scheduled = await waitFor(app.dashboard, (value) =>
      Boolean(cronIn(value, cron.id).runs.length),
    );

    const first = cronIn(scheduled, cron.id).runs[0];

    expect(first).toMatchObject({ status: 'started' });
    await answered(app, first?.chat);

    const [second] = (await app.crons.runCron(cron.id)).runs;

    expect(second).toMatchObject({ status: 'started', chat: first?.chat, manual: true });

    expect((await archivedRun(app, first?.chat)).summary).toStartWith('Morning briefing, ');
    expect(await app.dashboard()).toMatchObject({ chats: [], archivedCount: 1 });

    clock.offset += 24 * HOUR;

    const [tomorrow] = (await app.crons.runCron(cron.id)).runs;

    expect(tomorrow?.status).toBe('started');
    expect(tomorrow?.chat).not.toBe(first?.chat);

    const { chats = [], archivedCount } = await app.dashboard();

    expect(chats.length + archivedCount).toBe(2);
  });

  test("a prompt an agent wrote since isn't the owner's word in the chat it continues", async () => {
    const { app, clock } = await openCronApp();
    const cron = await app.crons.createCron(dueSoon(clock, { enabled: false, reuseChat: 'today' }));

    const run = async () => {
      const chat = (await app.crons.runCron(cron.id)).runs[0]?.chat;

      await archivedRun(app, chat);

      const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
        chat ?? ''
      ];

      if (!id) throw new Error('No chat.');

      return {
        chat,
        asked: (await app.harness.snapshot(ItemDoc, id, BACKGROUND_CONTEXT))?.item?.words?.some(
          ({ from }) => from === 'cron',
        ),
      };
    };

    const first = await run();

    expect(first.asked).toBe(true);

    await app.harness.commit(async (tx) => {
      const stored = (await tx.doc(CronsDoc, app.root.id)).crons[cron.id];

      if (stored) stored.unaskedPrompt = true;
    }, BACKGROUND_CONTEXT);

    expect(await run()).toEqual({ chat: first.chat, asked: false });
  });

  test("once today's chat is deleted, the next run starts a new one", async () => {
    const { app, clock } = await openCronApp();
    const cron = await app.crons.createCron(dueSoon(clock, { enabled: false, reuseChat: 'today' }));
    const [first] = (await app.crons.runCron(cron.id)).runs;

    await answered(app, first?.chat);
    await app.chats.remove(first?.chat ?? '');

    const [second] = (await app.crons.runCron(cron.id)).runs;

    expect(second?.status).toBe('started');
    expect(second?.chat).not.toBe(first?.chat);
  });

  test('until resolved, an open chat from yesterday gets the next run and an archived one does not', async () => {
    const { app, clock } = await openCronApp();
    const store = { harness: () => app.harness, root: () => app.root, context: BACKGROUND_CONTEXT };

    const cron = await app.crons.createCron(
      dueSoon(clock, { enabled: false, reuseChat: 'unresolved' }),
    );

    const [first] = (await app.crons.runCron(cron.id)).runs;

    await archivedRun(app, first?.chat);

    const [second] = (await app.crons.runCron(cron.id)).runs;

    expect(second?.chat).not.toBe(first?.chat);
    await archivedRun(app, second?.chat);

    await setArchived(store, { key: second?.chat ?? '', archived: false });
    clock.offset += 24 * HOUR;

    const [third] = (await app.crons.runCron(cron.id)).runs;

    expect(third).toMatchObject({ status: 'started', chat: second?.chat });
  });
});

const bill = (app: CronApp, key: string | undefined, total = 1) =>
  app.harness.commit(async (tx) => {
    const id = (await tx.doc(BoardDoc, app.root.id)).tickets[key ?? ''];

    if (!id) throw new Error('Missing the run’s chat.');

    const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total };

    (await tx.doc(UsageDoc, id)).models['fixture/fixture'] = {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost,
    };
  }, BACKGROUND_CONTEXT);

/**
 * A daily cron an hour later on the app's clock, which reads 7 PM today, local time: the day the real
 * clock stamps its chats with. However long the runs before it take, it comes due that same local
 * day, though by then it's the next day in UTC.
 */
const dueLaterToday = (clock: { offset: number }, input: Partial<CronInput> = {}): CronInput => {
  const evening = new Date().setHours(19, 0, 0, 0);

  clock.offset = evening - Date.now();

  return dailyAt(new Date(evening + HOUR), input);
};

describe('automatic run limits', () => {
  // After midnight UTC and before midnight here, when a UTC day and the local one differ.
  const timeZone = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'America/Chicago';
  });

  afterAll(() => {
    if (timeZone === undefined) delete process.env.TZ;
    else process.env.TZ = timeZone;
  });

  test('paused, scheduled runs skip with the reason and Run now still runs', async () => {
    const { app, clock } = await openCronApp({ settings: { automaticRunsPaused: true } });
    const cron = await app.crons.createCron(dueSoon(clock));

    comeDue(app, clock, cron);

    const dashboard = await waitFor(app.dashboard, (value) =>
      Boolean(cronIn(value, cron.id).runs.length),
    );

    expect(cronIn(dashboard, cron.id).runs[0]).toEqual({
      at: cron.nextRunAt ?? '',
      status: 'skipped',
      error: 'Automatic runs are paused.',
    });
    expect(dashboard.chats).toEqual([]);

    const [manual] = (await app.crons.runCron(cron.id)).runs;

    expect(manual).toMatchObject({ status: 'started', manual: true });
  });

  test("over the day's spend cap, scheduled runs skip", async () => {
    const { app, clock } = await openCronApp({ settings: { automaticSpendCap: 0.5 } });
    const cron = await app.crons.createCron(dueLaterToday(clock, { enabled: false }));
    const [spent] = (await app.crons.runCron(cron.id)).runs;

    await answered(app, spent?.chat);

    await bill(app, spent?.chat);

    comeDue(app, clock, await app.crons.setCronEnabled(cron.id, { enabled: true }));

    const dashboard = await waitFor(
      app.dashboard,
      (value) => cronIn(value, cron.id).runs.length === 2,
    );

    expect(cronIn(dashboard, cron.id).runs[0]).toMatchObject({ status: 'skipped' });
    expect(cronIn(dashboard, cron.id).runs[0]?.error).toBe(
      'Automatic runs spent $1.00 today, over the $0.50 cap.',
    );
  });

  test.each([
    [{ origin: 'agent' as const }, 'started'],
    [{ origin: 'agent' as const, unattended: true as const }, 'skipped'],
  ])(
    'a chat an agent started counts toward the cap only when a cron was behind it',
    async (as, status) => {
      const { app, clock } = await openCronApp({ settings: { automaticSpendCap: 0.5 } });
      const cron = await app.crons.createCron(dueLaterToday(clock, { enabled: false }));
      const [spent] = (await app.crons.runCron(cron.id)).runs;

      await answered(app, spent?.chat);
      await bill(app, spent?.chat);
      await app.harness.commit(async (tx) => {
        const id = (await tx.doc(BoardDoc, app.root.id)).tickets[spent?.chat ?? ''];
        const stored = id && (await tx.doc(ItemDoc, id)).item;

        if (!stored) throw new Error('Missing the run’s chat.');

        Object.assign(stored, as);
      }, BACKGROUND_CONTEXT);

      comeDue(app, clock, await app.crons.setCronEnabled(cron.id, { enabled: true }));

      const dashboard = await waitFor(
        app.dashboard,
        (value) => cronIn(value, cron.id).runs.length === 2,
      );

      expect(cronIn(dashboard, cron.id).runs[0]).toMatchObject({ status });
    },
  );

  test('a stale board entry does not stop runs under a spend cap', async () => {
    const { app, clock } = await openCronApp({ settings: { automaticSpendCap: 5 } });

    await app.harness.commit(async (tx) => {
      (await tx.doc(BoardDoc, app.root.id)).tickets.stale = app.root.id;
    }, BACKGROUND_CONTEXT);

    const cron = await app.crons.createCron(dueSoon(clock));

    comeDue(app, clock, cron);

    const dashboard = await waitFor(app.dashboard, (value) =>
      Boolean(cronIn(value, cron.id).runs.length),
    );

    expect(cronIn(dashboard, cron.id).runs[0]).toMatchObject({ status: 'started' });
  });

  test('a chat from yesterday counts only what it spent after a cron continued it today', async () => {
    const { app, clock } = await openCronApp({ settings: { automaticSpendCap: 0.5 } });
    const store = { harness: () => app.harness, root: () => app.root, context: BACKGROUND_CONTEXT };

    const cron = await app.crons.createCron(
      dueLaterToday(clock, { enabled: false, reuseChat: 'unresolved' }),
    );

    const [first] = (await app.crons.runCron(cron.id)).runs;

    await archivedRun(app, first?.chat);
    await bill(app, first?.chat);
    await setArchived(store, { key: first?.chat ?? '', archived: false });
    clock.offset += 24 * HOUR;

    const [second] = (await app.crons.runCron(cron.id)).runs;

    expect(second).toMatchObject({ status: 'started', chat: first?.chat });
    await archivedRun(app, first?.chat);
    await bill(app, first?.chat, 2);

    comeDue(app, clock, await app.crons.setCronEnabled(cron.id, { enabled: true }));

    const dashboard = await waitFor(
      app.dashboard,
      (value) => cronIn(value, cron.id).runs.length === 3,
    );

    expect(cronIn(dashboard, cron.id).runs[0]?.error).toBe(
      'Automatic runs spent $1.00 today, over the $0.50 cap.',
    );
  });
});

describe('cron scripts', () => {
  test('a script runs first: its output leads the prompt, a failure is reported and silence skips the run', async () => {
    const { app, clock, root } = await openCronApp();
    const scripts = join(root, 'scripts');

    await mkdir(join(scripts, 'lib'), { recursive: true });
    await writeFile(
      join(scripts, 'collect.sh'),
      'echo "coffee=brewed"\necho "home=$HASS_URL"\necho "due=$VISOR_CRON_AT"\necho "manual=$VISOR_CRON_MANUAL"\n',
    );
    await writeFile(join(scripts, 'quiet.sh'), 'exit 0\n');
    await writeFile(join(scripts, 'broken.sh'), 'echo "no token" >&2\nexit 3\n');
    await writeFile(join(scripts, '.env'), 'HASS_URL="http://ha.test"\n');
    await writeFile(join(scripts, 'lib', 'time.ts'), 'export {};\n');

    expect((await app.dashboard()).scripts).toEqual({
      folder: scripts,
      names: ['broken.sh', 'collect.sh', 'quiet.sh'],
    });

    const run = async (script: string) => {
      const cron = await app.crons.createCron(dueSoon(clock, { enabled: false, script }));
      const [latest] = (await app.crons.runCron(cron.id)).runs;
      const chats = (await app.dashboard()).chats ?? [];

      return { run: latest, chat: chats.find((chat) => chat.key === latest?.chat) };
    };

    const collected = await run('collect.sh');
    const description = collected.chat?.description ?? '';

    expect(collected.run?.status).toBe('started');
    expect(description).toStartWith('collect.sh ran just before this chat.');
    expect(description).toContain('coffee=brewed\nhome=http://ha.test');
    expect(description).toContain(`due=${collected.run?.at}`);
    expect(description).toContain('manual=1');
    expect(description.indexOf('coffee=brewed')).toBeLessThan(
      description.indexOf('Summarize the day.'),
    );

    const broken = await run('broken.sh');

    expect(broken.chat?.description).toStartWith(
      'broken.sh failed with exit code 3 just before this chat. Say so in your reply.',
    );
    expect(broken.chat?.description).toContain('no token');
    expect((await run('quiet.sh')).run).toMatchObject({ status: 'skipped', manual: true });
    expect((await run('quiet.sh')).run?.chat).toBeUndefined();
    expect(() =>
      parseCronInput(dueSoon(clock, { enabled: false, script: '../escape.sh' })),
    ).toThrow('script');
  });

  test('switching a cron off while its script runs starts no chat', async () => {
    const { app, clock, root } = await openCronApp();
    const scripts = join(root, 'scripts');
    const started = join(root, 'started');

    await mkdir(scripts, { recursive: true });
    await writeFile(join(scripts, 'slow.sh'), `touch "${started}"\nsleep 60\necho "late"\n`);

    const cron = await app.crons.createCron(dueSoon(clock, { script: 'slow.sh' }));

    comeDue(app, clock, cron);

    await eventually(() => Bun.file(started).exists(), { interval: 50 });

    const task = (await app.harness.inspect(BACKGROUND_CONTEXT)).tasks.find(
      ({ record }) => record.kind === 'durable.cron',
    );

    if (!task) throw new Error('Missing the cron task.');

    await app.crons.setCronEnabled(cron.id, { enabled: false });
    await app.harness.waitForTask(task.record.id, BACKGROUND_CONTEXT);

    expect((await app.dashboard()).chats).toEqual([]);
  });
});

describe('linked cron context', () => {
  test('missing sources remain visible as skipped runs without starting a chat', async () => {
    const { app, clock } = await openCronApp();
    const context = { eventIds: ['event-missing'] };
    const input = dueSoon(clock, { enabled: false, context });
    const cron = await app.crons.createCron(input);

    expect(cron.context).toEqual(context);
    expect(cron.enabled).toBe(false);
    expect(cron.nextRunAt).toBeUndefined();

    const manual = await app.crons.runCron(cron.id);

    expect(manual.runs[0]).toMatchObject({ status: 'skipped', manual: true });
    expect(manual.runs[0]?.error).toBeTruthy();
    expect((await app.dashboard()).chats).toEqual([]);

    const scheduled = await app.crons.editCron(cron.id, {
      ...input,
      enabled: true,
      revision: cron.revision,
    });

    comeDue(app, clock, scheduled);

    const dashboard = await waitFor(
      app.dashboard,
      (value) => cronIn(value, cron.id).runs.length === 2,
    );

    expect(cronIn(dashboard, cron.id).runs[0]).toMatchObject({ status: 'skipped' });
    expect(cronIn(dashboard, cron.id).runs[0]?.error).toBeTruthy();
    expect(dashboard.chats).toEqual([]);

    const unlinked = await app.crons.editCron(cron.id, {
      ...dueSoon(clock, { enabled: false }),
      revision: scheduled.revision,
    });

    expect(unlinked.context).toBeUndefined();
    expect(unlinked.enabled).toBe(false);
  });
});

describe('cron edits', () => {
  test('a one-off has to be in the future, and edits need the current revision', async () => {
    const { app, clock } = await openCronApp();

    await expect(
      app.crons.createCron(dueSoon(clock, { schedule: { kind: 'once', at: '2020-01-01T09:00' } })),
    ).rejects.toThrow('Pick a time in the future.');

    const cron = await app.crons.createCron(dueSoon(clock, { enabled: false }));

    const renamed = await app.crons.editCron(cron.id, {
      ...dueSoon(clock, { name: 'Renamed' }),
      revision: 0,
    });

    // The HTTP layer serializes what the action returns after its commit, so all of it must still read.
    expect(structuredClone(renamed).schedule.kind).toBe('weekly');

    await expect(
      app.crons.editCron(cron.id, { ...dueSoon(clock, { name: 'Again' }), revision: 0 }),
    ).rejects.toThrow('This cron changed');
  });

  test('an edit turns off Discord, a DM and a script it leaves out', async () => {
    const { app, clock, root } = await openCronApp();

    await addScript(root, 'collect.sh');

    const cron = await app.crons.createCron(
      dueSoon(clock, { enabled: false, discord: true, discordDm: true, script: 'collect.sh' }),
    );

    expect(cron).toMatchObject({ discord: true, discordDm: true, script: 'collect.sh' });

    const channel = await app.crons.editCron(cron.id, {
      ...dueSoon(clock, { enabled: false, discord: true }),
      revision: cron.revision,
    });

    expect(channel.discord).toBe(true);
    expect(channel).not.toHaveProperty('discordDm');
    expect(channel).not.toHaveProperty('script');

    const off = await app.crons.editCron(cron.id, {
      ...dueSoon(clock, { enabled: false }),
      revision: channel.revision,
    });

    expect(off).not.toHaveProperty('discord');
  });
});

describe('cron input', () => {
  test('a bad field reads as the cron message, and a bad revision as its own', () => {
    const clock = { offset: 0 };

    expect(() => parseCronInput({ ...dueSoon(clock), name: ' ' })).toThrow('Provide a name');
    expect(() => parseCronInput({ ...dueSoon(clock), extra: true })).toThrow('Provide a name');
    expect(() => parseCronEdit({ ...dueSoon(clock), revision: -1 })).toThrow(
      'Provide the current cron revision.',
    );
    expect(() => parseEnabled({})).toThrow('Say whether the cron is on.');
    expect(parseCronInput({ ...dueSoon(clock), name: ' Briefing ', discordDm: true })).toEqual({
      ...dueSoon(clock),
      name: 'Briefing',
    });
  });
});

describe('crons in VMs', () => {
  test('a new cron runs where its project’s chats do, unless it says otherwise', async () => {
    const { app, clock, root } = await openCronApp();
    const shop = join(root, 'shop');
    const site = join(root, 'site');

    for (const path of [shop, site]) await Bun.spawn(['git', 'init', '--quiet', path]).exited;

    await seedProjects(app, [shop, site]);
    await app.projects.editProject({
      path: shop,
      name: 'Shop',
      color: 'default',
      icon: 'auto',
      vm: shop,
    });

    const made = async (input: Partial<CronInput>) =>
      (await app.crons.createCron(dueSoon(clock, { enabled: false, ...input }))).inVm;

    expect(await made({ project: shop })).toBe(true);
    expect(await made({ project: shop, inVm: false })).toBe(false);
    expect(await made({ project: site })).toBe(false);
    expect(await made({})).toBe(false);
  });
});

describe('cron models', () => {
  test('a run starts on the cron’s model, or the default once that model is gone', async () => {
    const { app, clock } = await openCronApp();
    const model = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' } as const;
    const cron = await app.crons.createCron(dueSoon(clock, { enabled: false, model }));
    const [chosen] = (await app.crons.runCron(cron.id)).runs;

    expect((await app.conversations.snapshot(chosen?.chat ?? '')).agent).toMatchObject({
      model: { provider: 'fixture', id: 'fixture' },
      thinkingLevel: 'high',
    });

    const gone = await app.crons.editCron(cron.id, {
      ...dueSoon(clock, { enabled: false, model: { ...model, provider: 'gone' } }),
      revision: cron.revision,
    });

    const [fallback] = (await app.crons.runCron(gone.id)).runs;

    expect((await app.conversations.snapshot(fallback?.chat ?? '')).agent).toMatchObject({
      model: { provider: 'fixture', id: 'fixture' },
    });

    const cleared = await app.crons.editCron(cron.id, {
      ...dueSoon(clock, { enabled: false }),
      revision: gone.revision,
    });

    expect(cleared).not.toHaveProperty('model');
  });
});

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };

type Step = (id: string, asked: string) => ReturnType<typeof fauxToolCall>;

const load: Step = () => fauxToolCall('tool_search', { query: 'cron' });

const cronAgent =
  (steps: Step[], projectStep: Step | undefined, results: string[]) =>
  (transcript: TranscriptContext) => {
    const answers = transcript.messages.filter((message) => message.role === 'toolResult');
    const last = answers.at(-1);
    const done = answers.length;

    if (last && last.toolName !== 'tool_search') results.push(JSON.stringify(last.content));

    const asked = JSON.stringify(transcript.messages.find((message) => message.role === 'user'));
    const project = asked.includes('Fix the build.');
    const projectSteps = projectStep ? [projectStep] : [];
    const step = (project ? projectSteps : steps)[done];

    const id =
      JSON.stringify(transcript.messages)
        .match(/cron-[0-9a-f-]{36}/g)
        ?.at(-1) ?? '';

    return step
      ? fauxAssistantMessage(step(id, asked), { stopReason: 'toolUse' })
      : fauxAssistantMessage('Done.');
  };

type ToolApp = Awaited<ReturnType<typeof openFixtureApplication>>;

const chatIn = (app: ToolApp) => async (content: string, directory?: string) => {
  const { key } = await app.chats.createChat({ content, mode: 'folder', folder: directory }, OWNER);
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  await (id && (await app.harness.conversation(id, BACKGROUND_CONTEXT)))?.waitForIdle(
    BACKGROUND_CONTEXT,
  );
};

const openToolApp = async (steps: Step[], projectStep?: Step) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-cron-tools-'));
  const { options, faux } = createFixtureModels();
  const results: string[] = [];

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;
  faux.setResponses(Array.from({ length: 12 }, () => cronAgent(steps, projectStep, results)));

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, root, results, chat: chatIn(app) };
};

test('a general chat makes, changes, lists and deletes crons, and a project chat has no cron tools', async () => {
  const { app, root, results, chat } = await openToolApp(
    [
      load,
      () =>
        fauxToolCall('cron', {
          action: 'save',
          name: 'Take out the recycling',
          prompt: 'Remind Chell to take out the recycling.',
          schedule: { kind: 'weekly', days: [6], times: ['09:00'] },
          timeZone: 'America/Chicago',
          discord: 'dm',
        }),
      (id) => fauxToolCall('cron', { action: 'save', id, enabled: false, discord: null }),
      () => fauxToolCall('cron', { action: 'list' }),
      (id) => fauxToolCall('cron', { action: 'delete', id }),
    ],
    () => fauxToolCall('cron', { action: 'list' }),
  );

  await chat('Remind me to take out the recycling.');

  const [made, changed, listed, deleted] = results;

  expect(made).toContain('Take out the recycling (on)');
  expect(made).toContain('posts to Discord DMs');
  expect(changed).toContain('Take out the recycling (off)');
  expect(changed).not.toContain('Discord');
  expect(changed).toContain('Remind Chell to take out the recycling.');
  expect(listed).toContain('Saturdays at 9:00 AM, America/Chicago');
  expect(deleted).toContain('Deleted cron-');
  expect((await app.dashboard()).crons).toEqual([]);

  await chat('Fix the build.', root);

  expect(results.at(-1)).toContain('Tool cron is not available');
});

test('an agent’s edit keeps a cron in its VM, so only the owner takes it out', async () => {
  const { app, chat } = await openToolApp([
    load,
    (id) => fauxToolCall('cron', { action: 'save', id, prompt: 'Read the database.' }),
  ]);

  const cron = await app.crons.createCron({
    name: 'Read my mail',
    prompt: 'Summarize new mail.',
    schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
    timeZone: 'UTC',
    inVm: true,
    enabled: true,
  });

  await chat(`Change what ${cron.id} does.`);

  const changed = (await app.dashboard()).crons?.find((item) => item.id === cron.id);

  expect(changed).toMatchObject({ prompt: 'Read the database.', inVm: true });
});

test("an edit keeps the model, fast mode, project and linked context it doesn't mention, and a cron whose project is gone can still be switched off", async () => {
  const { app, root, chat } = await openToolApp([
    load,
    (id, asked) =>
      asked.includes(' off')
        ? fauxToolCall('cron', { action: 'save', id, enabled: false })
        : fauxToolCall('cron', { action: 'save', id, name: 'Renamed', script: null }),
  ]);

  const site = join(root, 'site');
  const model = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' } as const;

  await Bun.spawn(['git', 'init', '--quiet', site]).exited;
  await seedProjects(app, [site]);
  await addScript(root, 'collect.ts');

  const cron = await app.crons.createCron({
    name: 'Check the site',
    prompt: 'Look at the site.',
    schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
    timeZone: 'UTC',
    project: site,
    script: 'collect.ts',
    context: { eventIds: ['event-source'] },
    model,
    fast: true,
    enabled: true,
  });

  await chat(`Rename ${cron.id} and drop its script.`);

  const renamed = (await app.dashboard()).crons?.find((item) => item.id === cron.id);

  expect(renamed).toMatchObject({
    name: 'Renamed',
    project: site,
    model,
    fast: true,
    context: { eventIds: ['event-source'] },
  });
  expect(renamed).not.toHaveProperty('script');
  expect(renamed?.enabled).toBe(true);

  await rm(site, { recursive: true, force: true });
  await chat(`Turn ${cron.id} off.`);

  expect((await app.dashboard()).crons?.find((item) => item.id === cron.id)?.enabled).toBe(false);
});

test('an edit keeps a project that has gone, but a new project has to exist', async () => {
  const { app, root } = await openToolApp([]);
  const site = join(root, 'site');

  await Bun.spawn(['git', 'init', '--quiet', site]).exited;
  await seedProjects(app, [site]);

  const input: CronInput = {
    name: 'Check the site',
    prompt: 'Look at the site.',
    schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
    timeZone: 'UTC',
    project: site,
    enabled: true,
  };

  const cron = await app.crons.createCron(input);

  await rm(site, { recursive: true, force: true });

  const renamed = await app.crons.editCron(cron.id, {
    ...input,
    name: 'Renamed',
    revision: cron.revision,
  });

  expect(renamed).toMatchObject({ name: 'Renamed', project: site });
  await expect(
    app.crons.editCron(cron.id, {
      ...input,
      project: join(root, 'gone'),
      revision: renamed.revision,
    }),
  ).rejects.toThrow('Choose one of your projects');
});

test('Run now pressed again while its script runs joins that run', async () => {
  const { app, clock, root } = await openCronApp();
  const scripts = join(root, 'scripts');
  const started = join(root, 'started');
  const release = join(root, 'release');

  await mkdir(scripts, { recursive: true });
  await writeFile(
    join(scripts, 'slow.sh'),
    `echo started >> "${started}"\nwhile [ ! -e "${release}" ]; do sleep 0.02; done\necho result\n`,
  );

  const cron = await app.crons.createCron(dueSoon(clock, { script: 'slow.sh' }));
  const first = app.crons.runCron(cron.id);

  await eventually(() => Bun.file(started).exists(), { interval: 20 });

  const again = app.crons.runCron(cron.id);

  await writeFile(release, '');

  const [one, two] = await Promise.all([first, again]);

  expect(two.runs).toEqual(one.runs);
  expect(one.runs).toHaveLength(1);
  expect(await Bun.file(started).text()).toBe('started\n');

  await app.crons.runCron(cron.id);
  expect(await Bun.file(started).text()).toBe('started\nstarted\n');
});

test('a scheduled script holds later ticks while Run now starts independently', async () => {
  const { app, clock, root } = await openCronApp();
  const scripts = join(root, 'scripts');
  const started = join(root, 'started');
  const release = join(root, 'release');
  const due = new Date(Math.ceil((Date.now() + 2 * MINUTE) / MINUTE) * MINUTE);
  const later = new Date(due.getTime() + 5 * MINUTE);

  await mkdir(scripts, { recursive: true });
  await writeFile(
    join(scripts, 'bench.sh'),
    `echo started >> "${started}"\nif [ "$VISOR_CRON_MANUAL" != 1 ]; then\n  while [ ! -e "${release}" ]; do sleep 0.02; done\nfi\necho result\n`,
  );

  const cron = await app.crons.createCron(
    dueSoon(clock, {
      script: 'bench.sh',
      schedule: {
        kind: 'weekly',
        days: [0, 1, 2, 3, 4, 5, 6],
        times: [due, later].map((date) => date.toISOString().slice(11, 16)),
      },
    }),
  );

  comeDue(app, clock, cron);

  try {
    await eventually(() => Bun.file(started).exists(), { interval: 20 });

    clock.offset += 6 * MINUTE;
    app.harness.resume();
    expect(await Bun.file(started).text()).toBe('started\n');
    expect(cronIn(await app.dashboard(), cron.id).runs).toEqual([]);

    const manual = await app.crons.runCron(cron.id);

    expect(manual.runs[0]).toMatchObject({
      status: 'started',
      manual: true,
    });
    expect(await Bun.file(started).text()).toBe('started\nstarted\n');
  } finally {
    await writeFile(release, '');
  }

  const dashboard = await waitFor(app.dashboard, (value) =>
    cronIn(value, cron.id).runs.some(
      (run) => run.status === 'started' && run.at === due.toISOString(),
    ),
  );

  const current = cronIn(dashboard, cron.id);

  expect(current.runs).toEqual([
    { at: later.toISOString(), status: 'skipped', error: 'The previous run was still running.' },
    expect.objectContaining({ status: 'started', at: due.toISOString() }),
    expect.objectContaining({ status: 'started', manual: true }),
  ]);
  expect(Date.parse(current.nextRunAt ?? '')).toBeGreaterThan(Date.now() + clock.offset);
  expect(await Bun.file(started).text()).toBe('started\nstarted\n');
});

describe('a stored cron that no longer fits', () => {
  test('is left out of the list, refuses to run and can still be deleted', async () => {
    const { app, clock } = await openCronApp();
    const good = await app.crons.createCron(dueSoon(clock, { name: 'Good', enabled: false }));
    const bad = await app.crons.createCron(dueSoon(clock, { name: 'Bad', enabled: false }));

    await app.harness.commit(async (tx) => {
      const stored = (await tx.doc(CronsDoc, app.root.id)).crons[bad.id];

      if (stored) stored.name = '';
    }, BACKGROUND_CONTEXT);

    expect((await app.crons.listCrons()).map((cron) => cron.id)).toEqual([good.id]);
    await expect(app.crons.runCron(bad.id)).rejects.toThrow('no longer fit');
    expect(await app.crons.deleteCron(bad.id)).toEqual({ deleted: true });
  });
});

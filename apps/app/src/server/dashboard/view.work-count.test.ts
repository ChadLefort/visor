import { afterEach, expect, it, setSystemTime, spyOn } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ConversationId } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/chats/ticket';
import { workflowLookup } from '@visor/shared/workflow/workflow-config';

import { createDesktopBrowsers } from '~/server/browser/desktop';
import { readDashboardBoard } from '~/server/dashboard/board';
import { settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';
import { openCountedApplication, seedChats, seedToolCalls } from '~/server/work-count.fixture';
import type { CountedApplication } from '~/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async (
  config = loadConfig(),
  options: Pick<ApplicationOptions, 'desktopBrowsers'> = {},
) => {
  const counted = await openCountedApplication({ config, ...options });

  cleanups.push(counted.close);

  return counted;
};

const readDashboard = ({ request }: CountedApplication) => request('GET', '/api/dashboard');

// Past every window a read may reuse an earlier one in, as the stream's periodic reread finds it.
const fullReread = async (counted: CountedApplication) => {
  setSystemTime(new Date(Date.now() + 60_000));

  return counted.work(() => readDashboard(counted));
};

const archive = async (counted: CountedApplication, keys: string[]) => {
  for (const key of keys) {
    expect(
      (await counted.request('POST', '/api/conversations/archive', { key, archived: true })).status,
    ).toBe(200);
  }
};

it('reads no conversation again while nothing has changed', async () => {
  const counted = await open();

  await seedChats(counted, 4);
  await readDashboard(counted);

  const { result, work } = await counted.work(() => readDashboard(counted));

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
  expect(work.spawned).toEqual([]);
});

it('reads only the chat that changed since the last read', async () => {
  const counted = await open();
  const [changed] = await seedChats(counted, 4);

  await readDashboard(counted);

  expect(
    (await counted.request('POST', `/api/tickets/${changed}/title`, { title: 'Renamed' })).status,
  ).toBe(200);

  const { work } = await counted.work(() => readDashboard(counted));

  expect(work.storage.scanTasks).toBe(1);
  expect(work.spawned).toEqual([]);
});

it('does not read archived chats again on a full reread', async () => {
  const counted = await open();
  const [, , ...first] = await seedChats(counted, 4);

  await archive(counted, first);
  await readDashboard(counted);

  const few = await fullReread(counted);

  await archive(counted, await seedChats(counted, 6));
  await readDashboard(counted);

  const many = await fullReread(counted);

  expect(many.work.scans).toBe(few.work.scans);
});

it('checks many archived chats a few at a time, so other work gets a turn in between', async () => {
  const counted = await open();
  const { app } = counted;

  await archive(counted, await seedChats(counted, 25));

  const checked = new Map<ConversationId, Ticket>();
  let sinceTurn = 0;
  let most = 0;

  let checking = true;

  const turn = () => {
    sinceTurn = 0;

    if (checking) setImmediate(turn);
  };

  turn();

  const { archived } = await readDashboardBoard(
    app.harness,
    app.root,
    workflowLookup((await app.settings.snapshot()).settings),
    {
      reuse: {
        open: { get: () => undefined, set: () => {} },
        archived: {
          get: (id) => checked.get(id),
          set: (id, ticket) => {
            checked.set(id, ticket);
            sinceTurn += 1;
            most = Math.max(most, sinceTurn);
          },
        },
      },
      browsing: () => false,
    },
  );

  checking = false;
  expect(archived).toBe(25);
  expect(checked.size).toBe(25);
  expect(most).toBeLessThan(25);
});

it('reads no open chat again on a full reread, however long its last run was', async () => {
  const counted = await open();

  for (const key of await seedChats(counted, 3)) await seedToolCalls(counted, key, 20);

  await readDashboard(counted);

  const { work } = await fullReread(counted);

  expect(work.scans).toBe(0);
  expect(work.rows).toBe(0);
});

it('shows a changed workflow at once on work whose conversation has not changed', async () => {
  const projects = await mkdtemp(join(tmpdir(), 'visor-dashboard-'));

  cleanups.push(() => rm(projects, { recursive: true, force: true }));

  const counted = await open(loadConfig({ JIRA_WORKSPACE: projects }));
  const { app } = counted;

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Open the chamber', description: '' });
  await settleChat(app, 'PROJ-1');

  const stagesOf = async () =>
    (await app.dashboard()).tickets.find(({ key }) => key === 'PROJ-1')?.stages;

  const before = await stagesOf();
  const saved = await app.settings.snapshot();
  const { workflow } = saved.settings;

  await app.settings.update({
    revision: saved.revision,
    settings: {
      ...saved.settings,
      workflow: {
        ...workflow,
        stages: workflow.stages.flatMap((stage) =>
          stage.id === 'validate' ? [stage, { ...stage, id: 'launch', name: 'Launch' }] : [stage],
        ),
      },
    },
  });

  expect(before?.map(({ id }) => id)).not.toContain('launch');
  expect((await stagesOf())?.map(({ id }) => id)).toContain('launch');
});

it('builds one dashboard for everything that shows it after a change', async () => {
  const counted = await open();
  const { app } = counted;
  const [key] = await seedChats(counted, 1);

  await app.dashboard();

  const builds = spyOn(app.settings.appearance, 'read');

  await counted.request('POST', `/api/tickets/${key}/title`, { title: 'Renamed' });
  builds.mockClear();

  await Promise.all([
    app.sharedDashboard.read(),
    app.needs.read(),
    app.needs.shared(),
    app.frame.chat(key).catch(() => undefined),
  ]);

  expect(builds).toHaveBeenCalledTimes(1);

  const { revision, settings } = await app.settings.snapshot();

  await app.settings.update({ revision, settings: { ...settings, eventNotifications: false } });

  expect((await app.sharedDashboard.read()).reminderNotices?.events).toBe(false);
});

it('answers without the tabs of a window that never does', async () => {
  const desktopBrowsers = createDesktopBrowsers();

  const counted = await open(loadConfig(), {
    desktopBrowsers: { ...desktopBrowsers, refresh: () => new Promise(() => {}) },
  });

  expect((await readDashboard(counted)).status).toBe(200);
});

it('carries no more for more archived chats than their count', async () => {
  const counted = await open();
  const [, , ...first] = await seedChats(counted, 4);

  await archive(counted, first);

  const few = await readDashboard(counted);

  await archive(counted, await seedChats(counted, 6));

  const many = await readDashboard(counted);

  // A count of archived chats may grow by a digit; a chat is several hundred bytes.
  expect(many.bytes - few.bytes).toBeLessThan(100);
});

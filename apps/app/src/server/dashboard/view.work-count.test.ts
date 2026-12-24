import { afterEach, expect, it, setSystemTime } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { settleChat } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { openCountedApplication, seedChats, seedToolCalls } from '~/server/work-count.fixture';
import type { CountedApplication } from '~/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async (config = loadConfig()) => {
  const counted = await openCountedApplication({ config });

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

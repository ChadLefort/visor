import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defaultHeartbeat } from '@visor/shared/heartbeat';
import { eventually } from '@visor/testing/eventually.fixture';

import { HeartbeatDoc } from '~/server/heartbeat/documents';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { crashTask, cutOffTask } from '~/server/runtime/revive.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const taskOf = async (app: Application) =>
  (await app.harness.snapshot(HeartbeatDoc, app.root.id, BACKGROUND_CONTEXT))?.task;

// Cut off before this start, or by it: a task left running at the limit ends once resumed.
for (const [when, cut] of [
  ['before', cutOffTask],
  ['during', crashTask],
] as const) {
  test(`the heartbeat comes back when its task is cut off ${when} a restart`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-heartbeat-'));

    const config = {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    };

    const open = () =>
      openFixtureApplication({ config, modelOptions: createFixtureModels().options });

    cleanup.push(() => rm(root, { recursive: true, force: true }));

    const first = await open();

    // Only on the day after tomorrow, so the task sleeps rather than checking during the test.
    const saved = await first.heartbeat.save({
      ...defaultHeartbeat('UTC'),
      enabled: true,
      days: [(new Date().getUTCDay() + 2) % 7],
    });

    const ended = await taskOf(first);

    if (!ended) throw new Error('The heartbeat has no task.');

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
    expect((await second.heartbeat.view()).nextAt).toBe(saved.nextAt);
  });
}

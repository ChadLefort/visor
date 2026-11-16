import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, defineExtension, Harness } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { defaultMemoryReview } from '@visor/shared/memory';
import { WorkflowControlError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import { MemoryDoc } from '@/server/memory/documents';
import { reviveCutOffTasks } from '@/server/runtime/revive';
import { crashTask, cutOffTask } from '@/server/runtime/revive.fixture';

import { nextReview } from './schedule';
import { createMemoryReviewService } from './service';
import { createMemoryReviewTask } from './task';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const owner = { id: 'owner', username: 'owner', name: 'Owner' };
const model = { provider: 'fixture', modelId: 'fixture-model', thinkingLevel: 'off' } as const;

// A review with no memories to check, on its own database in a temporary folder.
const open = async (database: string, options: { signedIn?: boolean; badModel?: boolean } = {}) => {
  const registry = createRegistry();

  const task = createMemoryReviewTask({
    memories: async () => [],
    startChat: async () => {},
    readTurn: async () => ({ status: 'waiting', messages: [] }),
    waitForIdle: async () => true,
    gate: async () => undefined,
  });

  registry.install(defineExtension({ name: 'durable.memory-review', tasks: [task] }));

  const harness = await Harness.open(
    await openNodeSqliteStorage(database),
    { models: createModels(), registry },
    context,
  );

  const root = await harness.root(context);

  const service = createMemoryReviewService({
    harness: () => harness,
    root: () => root,
    context,
    task,
    checkModel: async (chosen) => {
      if (options.badModel) throw new Error('That model isn’t available.');

      return chosen;
    },
    ...(options.signedIn === false ? {} : { owner }),
    now: Date.now,
  });

  const review = async () => (await harness.snapshot(MemoryDoc, root.id, context))?.review;

  return { harness, root, service, review, close: () => harness.close(context) };
};

const folder = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-memory-review-'));

  cleanup.push(() => rm(root, { recursive: true, force: true }));

  return join(root, 'state.sqlite');
};

const opened = async (options?: Parameters<typeof open>[1]) => {
  const app = await open(await folder(), options);

  cleanup.push(app.close);

  return app;
};

// Only on the day after tomorrow, so the task sleeps rather than reviewing during the test.
const later = () => [(new Date().getUTCDay() + 2) % 7];

test('saving tidies the settings and waits for the time rather than reviewing at once', async () => {
  const app = await opened();
  const days = later();

  app.harness.resume();
  await app.service.save({ ...defaultMemoryReview('UTC'), enabled: true, days, model: null });

  const review = await app.review();

  const task = await eventually(async () => {
    const found = review?.task && (await app.harness.getTask(review.task, context));

    return found?.state.status === 'sleeping' ? found : undefined;
  });

  expect(review?.settings).toEqual({ ...defaultMemoryReview('UTC'), enabled: true, days });
  expect(review?.revision).toBe(1);
  expect(review?.owner).toEqual(owner);
  expect(review?.nextAt).toBe(nextReview(Date.now(), { time: '03:00', days, timeZone: 'UTC' }));
  expect(task.state).toMatchObject({ until: review?.nextAt });
  expect(review?.runs).toEqual([]);
});

test('every day is left out and other days are sorted', async () => {
  const app = await opened();

  await app.service.save({ ...defaultMemoryReview('UTC'), days: [6, 0, 1, 2, 3, 4, 5], model });
  expect((await app.review())?.settings).toEqual({ ...defaultMemoryReview('UTC'), model });

  await app.service.save({ ...defaultMemoryReview('UTC'), days: [5, 1] });
  expect((await app.review())?.settings?.days).toEqual([1, 5]);
});

test('a review that’s off or has no days waits for nothing', async () => {
  const app = await opened();

  for (const settings of [
    defaultMemoryReview('UTC'),
    { ...defaultMemoryReview('UTC'), enabled: true, days: [] },
  ]) {
    await app.service.save(settings);

    const review = await app.review();

    expect(review?.task).toBeUndefined();
    expect(review?.nextAt).toBeUndefined();
  }

  expect((await app.review())?.revision).toBe(2);
});

test('saving needs the owner and a model Visor can run', async () => {
  const signedOut = await opened({ signedIn: false });

  await expect(signedOut.service.save(defaultMemoryReview('UTC'))).rejects.toBeInstanceOf(
    WorkflowControlError,
  );
  await expect(signedOut.service.run()).rejects.toBeInstanceOf(WorkflowControlError);

  const badModel = await opened({ badModel: true });

  await expect(badModel.service.save({ ...defaultMemoryReview('UTC'), model })).rejects.toThrow(
    'That model isn’t available.',
  );
  expect((await badModel.review())?.revision ?? 0).toBe(0);
});

test('Review now runs before any settings are saved, on this machine’s zone', async () => {
  const app = await opened();

  app.harness.resume();
  await app.service.run();

  const review = await eventually(async () => {
    const stored = await app.review();

    return stored?.runs.length ? stored : undefined;
  });

  expect(review.settings).toEqual(
    defaultMemoryReview(Intl.DateTimeFormat().resolvedOptions().timeZone),
  );
  expect(review.revision).toBe(1);
  // Nothing to check, since the fixture has no memories.
  expect(review.runs[0]).toMatchObject({ outcome: 'skipped' });
  expect(review.nextAt).toBeUndefined();
});

// Cut off before this start, or by it: a task left running at the limit ends once resumed.
for (const [when, cut] of [
  ['before', cutOffTask],
  ['during', crashTask],
] as const) {
  test(`the review comes back when its task is cut off ${when} a restart`, async () => {
    const database = await folder();
    const first = await open(database);

    await first.service.save({ ...defaultMemoryReview('UTC'), enabled: true, days: later() });

    const saved = await first.review();
    const ended = saved?.task;

    if (!ended) throw new Error('The review has no task.');

    // As if Visor stopped in the middle of a review.
    await first.root.commit(async (tx) => {
      (await tx.doc(MemoryDoc, first.root.id)).review.running = 1;
    }, context);
    await first.close();
    await cut(database, ended);

    const second = await open(database);

    cleanup.push(second.close);
    await reviveCutOffTasks(second.harness, second.service.revive);
    second.harness.resume();

    const revived = await eventually(async () => {
      const task = (await second.review())?.task;

      return task === ended ? undefined : task;
    });

    expect((await second.harness.getTask(ended, context))?.state.status).toBe('terminal');
    expect((await second.harness.getTask(revived, context))?.state.status).not.toBe('terminal');
    expect((await second.review())?.nextAt).toBe(saved.nextAt);
    expect((await second.review())?.running).toBeUndefined();
  });
}

test('a restart leaves a review that’s still going running', async () => {
  const database = await folder();
  const first = await open(database);

  await first.service.save({ ...defaultMemoryReview('UTC'), enabled: true, days: later() });
  await first.root.commit(async (tx) => {
    (await tx.doc(MemoryDoc, first.root.id)).review.running = 1;
  }, context);
  await first.close();

  const second = await open(database);

  cleanup.push(second.close);
  await second.service.revive();

  expect((await second.review())?.running).toBe(1);
});

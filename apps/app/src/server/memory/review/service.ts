import type { TaskId, Tx } from '@earendil-works/pi-durable';
import {
  defaultMemoryReview,
  type MemoryReviewInput,
  type MemoryReviewSettings,
} from '@visor/shared/memory';
import type { AgentSettings } from '@visor/shared/types';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { checkChosenModel } from '@/server/chats/chosen-model';
import { MemoryDoc } from '@/server/memory/documents';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { startBackgroundTask } from '@/server/runtime/harness';
import { reviveCutOff } from '@/server/runtime/revive';

import { nextReview } from './schedule';
import type { MemoryReviewTask } from './task';

type MemoryReviewServiceOptions = FeatureContext & {
  task: MemoryReviewTask;
  /** Checks the model is one Visor can run, with a level it supports. */
  checkModel: (model: AgentSettings) => Promise<AgentSettings>;
  /** Whose chats each review starts. */
  owner?: OwnerPrincipal;
  /** The Harness clock, so the schedule and the task that waits for it agree. */
  now: () => number;
};

const OWNER_REQUIRED = 'Sign in to set up the memory review.';

/** Every day left out, and `model: null` back to the default model. */
const reviewSettings = ({ model, days, ...input }: MemoryReviewInput): MemoryReviewSettings => ({
  ...input,
  ...(model ? { model } : {}),
  ...(days && days.length < 7 ? { days: days.toSorted((a, b) => a - b) } : {}),
});

const checkedModel = async (
  options: MemoryReviewServiceOptions,
  settings: MemoryReviewSettings,
) => {
  if (!settings.model) return settings;

  return { ...settings, model: await checkChosenModel(options.checkModel, settings.model) };
};

// Each save gets a fresh task for its revision. The one it replaces isn't aborted: one checking
// entries still records what it found, and one asleep retires when it wakes to a newer revision.
// Switching it on waits for the time, since Review now is there to see it work.
const save = async (options: MemoryReviewServiceOptions, input: MemoryReviewInput) => {
  const owner = ownerOf(options, OWNER_REQUIRED);
  const settings = await checkedModel(options, reviewSettings(input));
  const root = options.root();

  await root.commit(async (tx) => {
    const { review } = await tx.doc(MemoryDoc, root.id);
    const at = settings.enabled ? nextReview(options.now(), settings) : undefined;

    review.settings = settings;
    review.revision++;
    review.owner = { ...owner };
    review.nextAt = at;
    review.task =
      at === undefined
        ? undefined
        : await startBackgroundTask(tx, options.task, { revision: review.revision, at });
  }, options.context);
};

/**
 * One review now, of every memory whether it changed or not, even before the settings are saved.
 * Its revision retires the waiting task, so the two never review at once, and the schedule carries
 * on after it while the review is on.
 */
const run = async (options: MemoryReviewServiceOptions) => {
  const owner = ownerOf(options, OWNER_REQUIRED);
  const root = options.root();

  await root.commit(async (tx) => {
    const { review } = await tx.doc(MemoryDoc, root.id);

    // This machine's zone until the owner saves one from their browser.
    review.settings ??= defaultMemoryReview(Intl.DateTimeFormat().resolvedOptions().timeZone);
    review.revision++;
    review.owner = { ...owner };
    // Running from the press, so Settings says so before the task wakes.
    review.running = review.revision;
    review.task = await startBackgroundTask(tx, options.task, {
      revision: review.revision,
      at: options.now(),
      force: true,
    });
  }, options.context);
};

const live = async (tx: Tx, task: TaskId | undefined) => {
  const record = task && (await tx.task(task));

  return record ? !['completing', 'terminal'].includes(record.state.status) : false;
};

// A restart schedules the review again when Pi Durable ended its task for being cut off, from the
// review it was waiting for, or the next one if that's gone by. A review whose task ended without
// finishing isn't running any more.
const revive = async (options: MemoryReviewServiceOptions) => {
  const root = options.root();

  await root.commit(async (tx) => {
    const { review } = await tx.doc(MemoryDoc, root.id);
    const settings = review.settings;

    if (review.running !== undefined && !(await live(tx, review.task))) delete review.running;

    if (!settings?.enabled) return;

    await reviveCutOff(tx, review.task, async () => {
      const now = options.now();
      const at = review.nextAt && review.nextAt > now ? review.nextAt : nextReview(now, settings);

      review.nextAt = at;
      review.task =
        at === undefined
          ? undefined
          : await startBackgroundTask(tx, options.task, { revision: review.revision, at });
    });
  }, options.context);
};

export const createMemoryReviewService = (options: MemoryReviewServiceOptions) => ({
  save: (input: MemoryReviewInput) => save(options, input),
  run: () => run(options),
  revive: () => revive(options),
});

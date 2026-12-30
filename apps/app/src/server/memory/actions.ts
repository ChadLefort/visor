import { getLogger } from '@logtape/logtape';
import {
  defaultMemoryReview,
  entriesOf,
  MemoryReviewRunSchema,
  MemoryReviewSettingsSchema,
} from '@visor/shared/agents/memory';
import type {
  MemoryEntry,
  MemoryEntryChange,
  MemoryFiles,
  MemoryKeep,
  MemoryOverview,
  MemoryReviewInput,
  MemoryReviewView,
  MemorySettings,
  MemorySwitch,
} from '@visor/shared/agents/memory';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { MemoryStore } from '~/server/memory/files';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { entryHash, entryView, MemoryDoc } from './documents';
import type { MemoryState } from './documents';
import { holdsEntry } from './entry-change';
import { memoriesOf } from './memories';
import { reviewStatus } from './review/status';
import { saveEntry } from './save-entry';

type MemoryActionOptions = FeatureContext & {
  files: MemoryStore;
  projects: () => Promise<Pick<Project, 'path' | 'name'>[]>;
  review: {
    save: (input: MemoryReviewInput) => Promise<unknown>;
    run: () => Promise<unknown>;
  };
};

const logger = getLogger(['visor', 'memory', 'actions']);

const invalid = (error: unknown, fallback: string) =>
  error instanceof RequestError
    ? error
    : new RequestError('invalid-request', error instanceof Error ? error.message : fallback);

const defaultReview = () => defaultMemoryReview(localTimeZone());

const reviewSettings = (state: MemoryState | undefined) => {
  if (!state?.review.settings) return defaultReview();

  const parsed = z.safeParse(MemoryReviewSettingsSchema, state.review.settings);

  if (parsed.success) return parsed.data;

  logger.warning('The saved memory review settings no longer fit, so the defaults show.');

  return defaultReview();
};

const reportLeftOut = reportOnce();

const WHILE_REVIEWING_MS = 3000;

const reviewView = (state: MemoryState | undefined): MemoryReviewView => {
  const running = state?.review.running !== undefined;

  const review = {
    settings: reviewSettings(state),
    ...(state?.review.nextAt ? { nextAt: new Date(state.review.nextAt).toISOString() } : {}),
    running,
    ...(running ? { recheckMs: WHILE_REVIEWING_MS } : {}),
    runs: keepValid(state?.review.runs ?? [], MemoryReviewRunSchema, ({ index, problem }) => {
      reportLeftOut([state?.review.runs[index]?.at, problem], () => {
        logger.warning('Memory review run {index} was left out: {problem}', { index, problem });
      });
    }),
  };

  return { ...review, status: reviewStatus(review, new Date()) };
};

const flaggedFirst = (entries: MemoryEntry[]) => [
  ...entries.filter(({ flagged }) => flagged),
  ...entries.filter(({ flagged }) => !flagged),
];

const memoriesFor = async (options: MemoryActionOptions) => memoriesOf(await options.projects());

const readOverview = async (options: MemoryActionOptions): Promise<MemoryOverview> => {
  const { files } = options;
  const state = await options.harness().snapshot(MemoryDoc, options.root().id, options.context);

  const review = reviewView(state);

  return {
    enabled: !state?.off,
    folder: files.folder,
    entryLimit: await files.entryLimit(),
    memories: await Promise.all(
      (await memoriesFor(options)).map(async (memory) => ({
        ...memory,
        file: files.path(memory.id),
        limit: await files.limit(memory.id),
        enabled: !state?.disabled.includes(memory.id),
        entries: flaggedFirst(
          entriesOf(await files.read(memory.id)).map((text) => entryView(state, memory.id, text)),
        ),
      })),
    ),
    review,
  };
};

const readFiles = async (files: MemoryStore): Promise<MemorySettings> => ({
  ...(await files.readAll()),
  folder: files.folder,
  limits: {
    soul: await files.limit('soul'),
    memory: await files.limit('memory'),
    user: await files.limit('user'),
  },
});

const fileActions = (files: MemoryStore) => ({
  read: () => readFiles(files),
  save: async (input: Partial<MemoryFiles>) => {
    try {
      for (const file of ['soul', 'memory', 'user'] as const) {
        const text = input[file];

        if (text !== undefined) {
          await files.update(file, () => text);
        }
      }
    } catch (error) {
      throw invalid(error, 'Memory could not be saved.');
    }

    return readFiles(files);
  },
});

const setSwitch = (state: MemoryState, { id, enabled }: MemorySwitch) => {
  if (id === undefined) {
    if (enabled) {
      delete state.off;
    } else {
      state.off = true;
    }

    return;
  }

  state.disabled = state.disabled.filter((other) => other !== id);

  if (!enabled) {
    state.disabled.push(id);
  }
};

const keepEntry = (state: MemoryState, { id, entry }: MemoryKeep) => {
  const stored = Object.hasOwn(state.verdicts, id)
    ? state.verdicts[id]?.[entryHash(entry)]
    : undefined;

  if (!stored) {
    throw new RequestError('stale', 'That entry changed since it was reviewed.');
  }

  stored.kept = true;
};

export const createMemoryActions = (options: MemoryActionOptions) => {
  const { files } = options;
  const overview = () => readOverview(options);

  const known = async (id: string) => {
    if (!(await memoriesFor(options)).some((memory) => memory.id === id)) {
      throw new RequestError('invalid-request', 'Choose one of your memories.');
    }
  };

  const change = (update: (state: MemoryState) => void) =>
    options
      .root()
      .commit(async (tx) => update(await tx.doc(MemoryDoc, options.root().id)), options.context);

  return {
    ...fileActions(files),
    overview,
    switch: async (input: MemorySwitch) => {
      if (input.id !== undefined) {
        await known(input.id);
      }

      await change((state) => setSwitch(state, input));

      return overview();
    },
    changeEntry: async ({ id, ...entryChange }: MemoryEntryChange) => {
      await known(id);

      await saveEntry(options, { id, ...entryChange }, (entries) => {
        if (entryChange.entry !== undefined && !holdsEntry(entries, entryChange.entry)) {
          throw new RequestError('stale', 'That entry changed since this page read it.');
        }
      }).catch((error: unknown) => {
        throw invalid(error, 'Memory could not be saved.');
      });

      return overview();
    },
    keep: async (input: MemoryKeep) => {
      await known(input.id);
      await change((state) => keepEntry(state, input));

      return overview();
    },
    saveReview: async (input: MemoryReviewInput) => {
      await options.review.save(input);

      return overview();
    },
    review: async () => {
      await options.review.run();

      return overview();
    },
  };
};

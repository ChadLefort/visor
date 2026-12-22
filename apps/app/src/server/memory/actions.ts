import { getLogger } from '@logtape/logtape';
import {
  defaultMemoryReview,
  entriesOf,
  joinEntries,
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
  MemorySwitch,
} from '@visor/shared/agents/memory';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { keepValid, reportOnce } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { MemoryStore } from '~/server/memory/files';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { entryHash, entryView, forgetVerdicts, MemoryDoc } from './documents';
import type { MemoryState } from './documents';
import { memoriesOf } from './memories';
import { reviewStatus } from './review/status';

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
  new RequestError('invalid-request', error instanceof Error ? error.message : fallback);

const defaultReview = () => defaultMemoryReview(localTimeZone());

// This machine's zone until the owner saves one from their browser.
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

const fileActions = (files: MemoryStore) => ({
  read: async () => ({
    ...(await files.readAll()),
    folder: files.folder,
    limits: {
      soul: await files.limit('soul'),
      memory: await files.limit('memory'),
      user: await files.limit('user'),
    },
  }),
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

    return files.readAll();
  },
});

// The entries with one added, rewritten or removed. The entry is named by its text, so a change
// made since the page was read, by Visor or in another window, is never written over.
const changedEntries = (
  entries: string[],
  { entry, text }: Pick<MemoryEntryChange, 'entry' | 'text'>,
) => {
  const next = text === undefined ? undefined : joinEntries([text]);

  if (entry === undefined) {
    return next && !entries.includes(next) ? [...entries, next] : entries;
  }

  const at = entries.indexOf(joinEntries([entry]));

  if (at === -1) {
    throw new RequestError('stale', 'That entry changed since this page read it.');
  }

  return next && !entries.some((other, index) => other === next && index !== at)
    ? entries.with(at, next)
    : entries.toSpliced(at, 1);
};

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

      if (entryChange.text !== undefined) {
        await files.checkEntry(entryChange.text).catch((error: unknown) => {
          throw invalid(error, 'That entry is too long.');
        });
      }

      const saved = await files
        .update(id, (text) => joinEntries(changedEntries(entriesOf(text), entryChange)))
        .catch((error: unknown) => {
          if (error instanceof RequestError) {
            throw error;
          }

          throw invalid(error, 'Memory could not be saved.');
        });

      await change((state) => forgetVerdicts(state, id, entriesOf(saved)));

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

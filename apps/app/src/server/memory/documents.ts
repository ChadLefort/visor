import { createHash } from 'node:crypto';

import { defineDoc, type TaskId } from '@earendil-works/pi-durable';
import {
  isFlaggedVerdict,
  type MemoryEntry,
  type MemoryReviewRun,
  type MemoryReviewSettings,
  type MemoryVerdict,
} from '@visor/shared/memory';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';

const KEPT_RUNS = 12;

/** What a review made of one entry. `kept` is the owner's answer to a flag. */
export type StoredVerdict = { verdict: MemoryVerdict; reason?: string; at: string; kept?: true };

/**
 * The memory switches, what reviews found and the review's own schedule. The entries themselves
 * stay in their Markdown files.
 */
export type MemoryState = {
  /** Memory as a whole is off. */
  off?: true;
  /** The memories switched off, by id. */
  disabled: string[];
  /** Project chats from before projects had memory have been given it. */
  projectChats?: true;
  /** The latest verdict for each entry, by memory id and then the entry's hash. */
  verdicts: Record<string, Record<string, StoredVerdict>>;
  review: {
    settings?: MemoryReviewSettings;
    revision: number;
    owner?: OwnerPrincipal;
    /** The background task that waits for the next review, while it's on. */
    task?: TaskId;
    nextAt?: number;
    /** The revision of the review that's checking entries now. */
    running?: number;
    /** Each memory's entries and code as last reviewed, so one that hasn't changed is passed over. */
    seen: Record<string, string>;
    /** Newest first. */
    runs: MemoryReviewRun[];
  };
};

export const MemoryDoc = defineDoc<MemoryState>({
  kind: 'durable.memory',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ disabled: [], verdicts: {}, review: { revision: 0, seen: {}, runs: [] } }),
});

/** Names an entry by its text, so a verdict follows the entry and an edit starts it over. */
export const entryHash = (text: string) =>
  createHash('sha256').update(text.trim()).digest('hex').slice(0, 16);

/** Whether conversations read and save this memory. */
export const memoryOn = (state: Pick<MemoryState, 'off' | 'disabled'> | undefined, id: string) =>
  !state?.off && !state?.disabled.includes(id);

const verdictsOf = (state: Pick<MemoryState, 'verdicts'> | undefined, id: string) =>
  state && Object.hasOwn(state.verdicts, id) ? state.verdicts[id] : undefined;

export const verdictOf = (
  state: Pick<MemoryState, 'verdicts'> | undefined,
  id: string,
  text: string,
) => {
  const verdicts = verdictsOf(state, id);
  const hash = entryHash(text);

  return verdicts && Object.hasOwn(verdicts, hash) ? verdicts[hash] : undefined;
};

/** An entry a review called outdated that the owner hasn't kept, which prompts mark. */
export const possiblyOutdated = (
  state: Pick<MemoryState, 'verdicts'> | undefined,
  id: string,
  text: string,
) => {
  const stored = verdictOf(state, id, text);

  return stored?.verdict === 'outdated' && !stored.kept;
};

/** An entry with what the last review made of it, as the Memory page shows it. */
export const entryView = (
  state: Pick<MemoryState, 'verdicts'> | undefined,
  id: string,
  text: string,
): MemoryEntry => {
  const stored = verdictOf(state, id, text);

  if (!stored) return { text };

  return {
    text,
    verdict: stored.verdict,
    ...(stored.reason ? { reason: stored.reason } : {}),
    checkedAt: stored.at,
    ...(stored.kept ? { kept: true as const } : {}),
  };
};

/** Drops verdicts for entries a memory no longer holds. */
export const forgetVerdicts = (state: MemoryState, id: string, entries: readonly string[]) => {
  const verdicts = verdictsOf(state, id);

  if (!verdicts) return;

  const held = new Set(entries.map(entryHash));

  for (const hash of Object.keys(verdicts)) if (!held.has(hash)) delete verdicts[hash];

  if (!Object.keys(verdicts).length) delete state.verdicts[id];
};

/** Records a review's verdicts for a memory's entries, keeping the owner's answer to an old flag. */
export const recordVerdicts = (
  state: MemoryState,
  id: string,
  found: readonly { text: string; verdict: MemoryVerdict; reason?: string }[],
  at: string,
) => {
  // Read back through the document, so a memory's first verdicts are saved with it.
  state.verdicts[id] ??= {};

  const verdicts = state.verdicts[id];

  for (const { text, verdict, reason } of found) {
    const hash = entryHash(text);
    const kept = verdicts[hash]?.kept && isFlaggedVerdict(verdict);

    verdicts[hash] = {
      verdict,
      ...(reason ? { reason } : {}),
      at,
      ...(kept ? { kept: true as const } : {}),
    };
  }
};

export const recordRun = (state: MemoryState, run: MemoryReviewRun) => {
  state.review.runs = [run, ...state.review.runs].slice(0, KEPT_RUNS);
};

import { createHash } from 'node:crypto';

import { defineDoc } from '@earendil-works/pi-durable';
import type { TaskId } from '@earendil-works/pi-durable';
import { isFlaggedVerdict } from '@visor/shared/agents/memory';
import type {
  MemoryEntry,
  MemoryReviewRun,
  MemoryReviewSettings,
  MemoryVerdict,
} from '@visor/shared/agents/memory';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

const KEPT_RUNS = 12;

export type StoredVerdict = { verdict: MemoryVerdict; reason?: string; at: string; kept?: true };

export type MemoryState = {
  off?: true;
  disabled: string[];
  verdicts: Record<string, Record<string, StoredVerdict>>;
  review: {
    settings?: MemoryReviewSettings;
    revision: number;
    owner?: OwnerPrincipal;
    task?: TaskId;
    nextAt?: number;
    running?: number;
    seen: Record<string, string>;
    runs: MemoryReviewRun[];
  };
};

export const MemoryDoc = defineDoc<MemoryState>({
  kind: 'durable.memory',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ disabled: [], verdicts: {}, review: { revision: 0, seen: {}, runs: [] } }),
});

export const entryHash = (text: string) =>
  createHash('sha256').update(text.trim()).digest('hex').slice(0, 16);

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

export const possiblyOutdated = (
  state: Pick<MemoryState, 'verdicts'> | undefined,
  id: string,
  text: string,
) => {
  const stored = verdictOf(state, id, text);

  return stored?.verdict === 'outdated' && !stored.kept;
};

export const entryView = (
  state: Pick<MemoryState, 'verdicts'> | undefined,
  id: string,
  text: string,
): MemoryEntry => {
  const stored = verdictOf(state, id, text);

  if (!stored) return { text, flagged: false };

  return {
    text,
    verdict: stored.verdict,
    ...(stored.reason ? { reason: stored.reason } : {}),
    checkedAt: stored.at,
    ...(stored.kept ? { kept: true as const } : {}),
    flagged: !stored.kept && isFlaggedVerdict(stored.verdict),
  };
};

export const forgetVerdicts = (state: MemoryState, id: string, entries: readonly string[]) => {
  const verdicts = verdictsOf(state, id);

  if (!verdicts) return;

  const held = new Set(entries.map(entryHash));

  for (const hash of Object.keys(verdicts)) if (!held.has(hash)) delete verdicts[hash];

  if (!Object.keys(verdicts).length) delete state.verdicts[id];
};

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

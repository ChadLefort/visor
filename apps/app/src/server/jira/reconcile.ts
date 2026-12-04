import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import { lenient, LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments
// Jira Cloud's /search/jql index is eventually consistent; reconcileIssues (capped at 50 numeric
// issue IDs by Jira) forces read-after-write consistency for tickets Visor just edited.
export const RECONCILE_TTL_MS = 5 * 60_000;
export const MAX_RECONCILE = 50;
const MAX_KNOWN_IDS = 5000;
const NUMERIC_ID = /^[1-9]\d{0,15}$/;

const IdentitySchema = lenient({
  id: z.optional(z.union([z.string(), z.number()])),
  key: LooseTextSchema,
});

const numericId = (value: string | number | undefined): number | null => {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  if (typeof value === 'string' && NUMERIC_ID.test(value)) {
    const parsed = Number(value);

    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }

  return null;
};

export const createIssueReconciler = (now: () => number = Date.now) => {
  const known = new Map<string, number | null>();
  const written = new Map<number, number>();
  const unresolved = new Map<string, number>();

  const prune = (at: number) => {
    for (const [id, until] of written) {
      if (until <= at) written.delete(id);
    }

    for (const [key, until] of unresolved) {
      if (until <= at) unresolved.delete(key);
    }
  };

  const track = (id: number, until: number) => {
    written.delete(id);
    written.set(id, until);
  };

  const remember = (value: unknown) => {
    const { id, key } = IdentitySchema.parse(value);

    if (!JIRA_KEY.test(key)) return;

    const parsed = numericId(id);
    const existing = known.get(key);

    if (parsed === null && existing !== undefined && existing !== null) return;

    if (known.size >= MAX_KNOWN_IDS && !known.has(key)) known.clear();

    known.set(key, parsed);

    const pendingUntil = unresolved.get(key);

    if (pendingUntil !== undefined) {
      unresolved.delete(key);

      if (parsed !== null && pendingUntil > now()) track(parsed, pendingUntil);
    }
  };

  const markWritten = (key: string) => {
    if (!JIRA_KEY.test(key)) return;

    const until = now() + RECONCILE_TTL_MS;

    if (known.has(key)) {
      const id = known.get(key);

      if (id !== null && id !== undefined) track(id, until);

      return;
    }

    unresolved.delete(key);
    unresolved.set(key, until);
  };

  const ids = async (
    resolve: (key: string) => Promise<unknown>,
    signal?: AbortSignal,
  ): Promise<number[]> => {
    prune(now());

    if (unresolved.size > 0) {
      const keys = [...unresolved.keys()].slice(-MAX_RECONCILE);

      await Promise.all(
        keys.map(async (key) => {
          try {
            remember(await resolve(key));
            unresolved.delete(key);
          } catch (error) {
            if (signal?.aborted) throw error;

            unresolved.delete(key);
          }
        }),
      );
      prune(now());
    }

    return [...written.keys()].slice(-MAX_RECONCILE);
  };

  return { remember, markWritten, ids };
};

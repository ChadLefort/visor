import {
  activeDismissals,
  type NeedDismissal,
  type NeedDismissalsRequest,
  NeedDismissalsRequestSchema,
} from '@visor/shared/needs-you-dismissals';
import { parseRequest } from '@visor/shared/responses';

import type { FeatureContext } from '@/server/runtime/feature-context';

import { ClearedNoticesDoc } from './cleared';

// Clients prune what's gone as they write; this bounds what they can't tell is gone, like a muted
// event series.
const MAX_DISMISSALS = 500;

export const readNeedDismissals = async (
  { harness, root, context }: FeatureContext,
  now = Date.now(),
) =>
  activeDismissals((await harness().snapshot(ClearedNoticesDoc, root().id, context))?.needs, now);

export const parseNeedDismissals = (input: unknown) =>
  parseRequest(NeedDismissalsRequestSchema, input, 'Provide the Needs you rows to change.');

/**
 * Adds and removes dismissals on every device and returns those in force, newest first. Lapsed ones
 * go with each write, and a dismissal of the same key replaces the one before.
 */
export const updateNeedDismissals = async (
  options: FeatureContext,
  { add = [], remove = [] }: NeedDismissalsRequest,
  now = Date.now(),
) => {
  const root = options.root();
  const at = new Date(now).toISOString();
  const removed = new Set(remove);

  await root.commit(async (tx) => {
    const doc = await tx.doc(ClearedNoticesDoc, root.id);

    const kept = activeDismissals(doc.needs, now).filter(
      (dismissal) => !removed.has(dismissal.key),
    );

    const byKey = new Map<string, NeedDismissal>(
      [...kept, ...add.map((dismissal) => ({ ...dismissal, at }))].map((dismissal) => [
        dismissal.key,
        dismissal,
      ]),
    );

    doc.needs = [...byKey.values()]
      .toSorted((a, b) => b.at.localeCompare(a.at))
      .slice(0, MAX_DISMISSALS);
  }, options.context);

  return readNeedDismissals(options, now);
};

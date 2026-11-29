import { findChanges } from '../git/changes';
import type { GitChange } from '../git/changes';

export type ReviewChange = GitChange & { id: string; at: number };

const nowLength = ({ first, last }: GitChange) => last - first + 1;

export const reviewChanges = (looked: readonly string[], now: readonly string[]) => {
  let shift = 0;

  return findChanges(looked, now).map((change): ReviewChange => {
    const at = change.first - 1 + shift;

    shift += change.old.length - nowLength(change);

    return { ...change, at, id: `review-${at}` };
  });
};

type Edit = { start: number; remove: number; insert: readonly string[] };

// Top to bottom. A big change can pass the limit on arguments, which rules out splice.
const edited = (lines: readonly string[], edits: readonly Edit[]) => {
  const result: string[] = [];
  let from = 0;

  for (const { start, remove, insert } of edits) {
    for (const line of lines.slice(from, start)) result.push(line);

    for (const line of insert) result.push(line);

    from = start + remove;
  }

  for (const line of lines.slice(from)) result.push(line);

  return result;
};

export const rejectedLines = (now: readonly string[], changes: readonly ReviewChange[]) =>
  edited(
    now,
    changes.map((change) => ({
      start: change.first - 1,
      remove: nowLength(change),
      insert: change.old,
    })),
  );

export const acceptedLines = (
  looked: readonly string[],
  now: readonly string[],
  change: ReviewChange,
) =>
  edited(looked, [
    {
      start: change.at,
      remove: change.old.length,
      insert: now.slice(change.first - 1, change.last),
    },
  ]);

/**
 * Who a change is down to. Only if the one conversation running now is who it's been all along:
 * anything else here could have been someone else's.
 */
export const changedBy = (
  before: { count: number; by?: string },
  running: string | undefined,
): string | undefined => (!before.count || before.by === running ? running : undefined);

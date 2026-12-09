import type { MemoryReviewView } from '@visor/shared/agents/memory';

import { whenSaid } from '~/server/time/when-said';

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

const lastRun = ({ runs }: Pick<MemoryReviewView, 'runs'>, now: Date, timeZone: string) => {
  const last = runs[0];

  if (!last) return undefined;

  const when = `Last review ${whenSaid(last.at, now, timeZone)}`;

  if (last.outcome === 'reviewed') {
    return `${when}. ${plural(last.checked, 'entry', 'entries')} checked, ${last.flagged.toLocaleString('en-US')} flagged.`;
  }

  if (last.error) return `${when}. ${last.error}`;

  return `${when} ${last.outcome === 'skipped' ? 'was skipped' : 'failed'}.`;
};

export const reviewStatus = (
  review: Pick<MemoryReviewView, 'runs' | 'nextAt' | 'settings'>,
  now: Date,
) =>
  [
    lastRun(review, now, review.settings.timeZone),
    review.nextAt && `Next review ${whenSaid(review.nextAt, now, review.settings.timeZone)}.`,
  ].filter((line): line is string => Boolean(line));

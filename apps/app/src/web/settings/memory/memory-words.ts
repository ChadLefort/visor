import { isFlagged } from '@visor/shared/agents/memory';
import type { MemoryReviewView, MemorySummary } from '@visor/shared/agents/memory';

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const DAY = 86_400_000;

const dayOf = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate());

export const whenSaid = (value: string, now: Date) => {
  const time = new Date(value);

  if (Number.isNaN(time.getTime())) return 'at an unknown time';

  const days = Math.round((dayOf(time).getTime() - dayOf(now).getTime()) / DAY);
  const at = clock.format(time);

  if (days === 0) return `today at ${at}`;

  if (days === 1) return `tomorrow at ${at}`;

  if (days === -1) return `yesterday at ${at}`;

  return `on ${date.format(time)} at ${at}`;
};

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

export const entryCount = (count: number) =>
  count ? plural(count, 'entry', 'entries') : 'No entries';

export const flaggedCount = (memory: Pick<MemorySummary, 'entries'>) =>
  memory.entries.filter(isFlagged).length;

const lastRun = ({ runs }: MemoryReviewView, now: Date) => {
  const last = runs[0];

  if (!last) return undefined;

  const when = `Last review ${whenSaid(last.at, now)}`;

  if (last.outcome === 'reviewed') {
    return `${when}. ${plural(last.checked, 'entry', 'entries')} checked, ${last.flagged.toLocaleString()} flagged.`;
  }

  if (last.error) return `${when}. ${last.error}`;

  return `${when} ${last.outcome === 'skipped' ? 'was skipped' : 'failed'}.`;
};

export const reviewStatus = (review: MemoryReviewView, now: Date) =>
  [lastRun(review, now), review.nextAt && `Next review ${whenSaid(review.nextAt, now)}.`].filter(
    (line): line is string => Boolean(line),
  );

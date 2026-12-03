import type { MemoryReviewView } from '@visor/shared/agents/memory';

const DAY = 86_400_000;

const dayNumber = (time: Date, timeZone: string) =>
  Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone }).format(time)) / DAY;

const whenSaid = (value: string, now: Date, timeZone: string) => {
  const time = new Date(value);

  if (Number.isNaN(time.getTime())) return 'at an unknown time';

  const days = dayNumber(time, timeZone) - dayNumber(now, timeZone);

  const at = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(time);

  if (days === 0) return `today at ${at}`;

  if (days === 1) return `tomorrow at ${at}`;

  if (days === -1) return `yesterday at ${at}`;

  const date = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' });

  return `on ${date.format(time)} at ${at}`;
};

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

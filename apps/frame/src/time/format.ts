// Formatters cost far more to make than to use on the frame, so each is made once and kept. The
// page reloads every night, which picks up a changed locale or time zone.
export const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

const longDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
export const shortWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
export const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const period = new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true });

const periodOf = (date: Date) =>
  period.formatToParts(date).find((part) => part.type === 'dayPeriod')?.value;

export const clockText = (date: Date) =>
  clock
    .formatToParts(date)
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim();

export const timeText = (date: Date, now: Date) =>
  periodOf(date) === periodOf(now) ? clockText(date) : clock.format(date);

const DAY = 86_400_000;

export const midnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Rounded, since a day that starts or ends summer time is an hour short or long.
const daysBetween = (from: Date, to: Date) => Math.round((midnight(to) - midnight(from)) / DAY);

export const whenText = (date: Date, now: Date) => {
  const days = daysBetween(now, date);

  if (days === 0) return timeText(date, now);

  const time = clock.format(date);

  if (days === 1) return `Tomorrow ${time}`;

  return days > 1 && days < 7
    ? `${shortWeekday.format(date)} ${time}`
    : `${monthDay.format(date)} ${time}`;
};

export const sinceText = (date: Date, now: Date) =>
  date.toDateString() === now.toDateString() ? clock.format(date) : whenText(date, now);

export const dateText = (date: Date) => longDate.format(date);

export const spanText = (start: Date, end: Date | undefined) => {
  if (!end) return clock.format(start);

  return periodOf(start) === periodOf(end)
    ? `${clockText(start)} to ${clock.format(end)}`
    : `${clock.format(start)} to ${clock.format(end)}`;
};

const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

export const shortDateText = (date: Date) => shortDate.format(date);

export const weekdayText = (date: Date) => weekday.format(date);

const MINUTE = 60_000;

const span = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / MINUTE));

  if (minutes < 60) return `${minutes} m`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours} h ${rest} m` : `${hours} h`;
};

export const untilText = (ms: number) => `in ${span(ms)}`;

export const lastedText = (ms: number) => span(ms);

export const agoText = (ms: number) => `${span(ms)} ago`;

export const localDateKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
    .join('-');

export const fromKey = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);

  return new Date(year, month - 1, day);
};

export const dayKeyText = (key: string) => longDate.format(fromKey(key));

export const dayNameText = (date: Date, now: Date) => {
  const days = daysBetween(now, date);

  if (days === 0) return 'Today';

  if (days === 1) return 'Tomorrow';

  return days > 1 && days < 7 ? weekday.format(date) : longDate.format(date);
};

export const dueInText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue) return 'Overdue';

  if (!due) return undefined;

  const days = daysBetween(now, fromKey(due));

  if (days <= 0) return 'Due today';

  if (days === 1) return 'Due tomorrow';

  if (days < 14) return `In ${days} days`;

  return `In ${Math.round(days / 7)} weeks`;
};

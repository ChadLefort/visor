import { dueDays } from '@visor/frame-shared/devices/format';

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

export const midnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export const dateText = (date: Date) => longDate.format(date);

const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

export const shortDateText = (date: Date) => shortDate.format(date);

export const weekdayText = (date: Date) => weekday.format(date);

export const localDateKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
    .join('-');

export const fromKey = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);

  return new Date(year, month - 1, day);
};

export const dayKeyText = (key: string) => longDate.format(fromKey(key));

export const dueInText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue) return 'Overdue';

  if (!due) return undefined;

  const days = dueDays(due, now.getTime());

  if (days <= 0) return 'Due today';

  if (days === 1) return 'Due tomorrow';

  if (days < 14) return `In ${days} days`;

  return `In ${Math.round(days / 7)} weeks`;
};

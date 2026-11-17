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

/** The time as a clock face shows it, "7:42", without AM or PM. */
export const clockText = (date: Date) =>
  clock
    .formatToParts(date)
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim();

/** An event's time: "9:30" in the same half of the day as `now`, "6:30 PM" otherwise. */
export const timeText = (date: Date, now: Date) =>
  periodOf(date) === periodOf(now) ? clockText(date) : clock.format(date);

const DAY = 86_400_000;

/** A date's local midnight, in milliseconds. */
export const midnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Rounded, since a day that starts or ends summer time is an hour short or long.
const daysBetween = (from: Date, to: Date) => Math.round((midnight(to) - midnight(from)) / DAY);

/**
 * When something next happens, with its day once it isn't today: "12:21 PM", "Tomorrow 12:21 AM",
 * "Fri 9:00 AM" within a week, "Nov 20 9:00 AM" past it.
 */
export const whenText = (date: Date, now: Date) => {
  const days = daysBetween(now, date);

  if (days === 0) return timeText(date, now);

  const time = clock.format(date);

  if (days === 1) return `Tomorrow ${time}`;

  return days > 1 && days < 7
    ? `${shortWeekday.format(date)} ${time}`
    : `${monthDay.format(date)} ${time}`;
};

/** When something past began: "5:12 PM" today, else with its day, as `whenText` says it. */
export const sinceText = (date: Date, now: Date) =>
  date.toDateString() === now.toDateString() ? clock.format(date) : whenText(date, now);

/** "Wednesday, November 11". */
export const dateText = (date: Date) => longDate.format(date);

/**
 * When something happens, from its start to its end: "2:00 to 3:30 PM" within one half of the day,
 * "11:30 AM to 12:15 PM" across noon, and its start alone without an end.
 */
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

/** "Wed, Nov 11", for a narrow card. */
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

/** "in 1 h 48 m". */
export const untilText = (ms: number) => `in ${span(ms)}`;

/** "1 h 48 m", how long something has lasted. */
export const lastedText = (ms: number) => span(ms);

/** "12 m ago". */
export const agoText = (ms: number) => `${span(ms)} ago`;

/** A local date as `YYYY-MM-DD`, the form to-do due dates take. */
export const localDateKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
    .join('-');

/** A local `YYYY-MM-DD` date as that day's local midnight. */
export const fromKey = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);

  return new Date(year, month - 1, day);
};

/** A local `YYYY-MM-DD` date in full: "Thursday, November 12". */
export const dayKeyText = (key: string) => longDate.format(fromKey(key));

/** A day beside today, said the way a person would: "Today", "Tomorrow", else "Friday". */
export const dayNameText = (date: Date, now: Date) => {
  const days = daysBetween(now, date);

  if (days === 0) return 'Today';

  if (days === 1) return 'Tomorrow';

  return days > 1 && days < 7 ? weekday.format(date) : longDate.format(date);
};

/**
 * How far off a to-do's due day is, for its pill: "Overdue", "Due today", "Due tomorrow",
 * "In 5 days" or "In 3 weeks"; none for an undated one.
 */
export const dueInText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue) return 'Overdue';

  if (!due) return undefined;

  const days = daysBetween(now, fromKey(due));

  if (days <= 0) return 'Due today';

  if (days === 1) return 'Due tomorrow';

  if (days < 14) return `In ${days} days`;

  return `In ${Math.round(days / 7)} weeks`;
};

export const readingText = (state: string, unit: string | undefined) => {
  const value = Number(state);

  if (state.trim() === '' || !Number.isFinite(value)) return unit ? `${state} ${unit}` : state;

  const shown = String(Math.round(value * 10) / 10);

  if (!unit) return shown;

  if (unit.startsWith('°')) return `${shown}°`;

  return unit === '%' ? `${shown}%` : `${shown} ${unit}`;
};

export const FRAME_READING_CASES: readonly { state: string; unit?: string; text: string }[] = [
  { state: '71.42', unit: '°F', text: '71.4°' },
  { state: '50.9', unit: '%', text: '50.9%' },
  { state: '1013.25', unit: 'hPa', text: '1013.3 hPa' },
  { state: '21', unit: '°C', text: '21°' },
  { state: '4', text: '4' },
  { state: '-3.25', unit: '°C', text: '-3.2°' },
  { state: '-0.04', unit: 'kW', text: '0 kW' },
  { state: '12345678.3', unit: 'Wh', text: '12345678.3 Wh' },
  { state: '9876543210', unit: 'B', text: '9876543210 B' },
];

type FormatName = 'clock' | 'period' | 'weekday' | 'shortWeekday' | 'monthDay' | 'longDate';

// Formatters cost far more to make than to use on the frame, so each is made once, when first used.
let formats: Record<FormatName, Intl.DateTimeFormat> | undefined;

export const frameFormats = () => {
  formats ??= {
    clock: new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }),
    period: new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }),
    weekday: new Intl.DateTimeFormat(undefined, { weekday: 'long' }),
    shortWeekday: new Intl.DateTimeFormat(undefined, { weekday: 'short' }),
    monthDay: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }),
    longDate: new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    }),
  };

  return formats;
};

export const midnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// Rounded, since a day that starts or ends summer time is an hour short or long.
const daysBetween = (from: Date, to: Date) =>
  Math.round((midnight(to) - midnight(from)) / 86_400_000);

export const dayOf = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);

  return new Date(year, month - 1, day);
};

export const dueDays = (due: string, now: number) => daysBetween(new Date(now), dayOf(due));

export const dueLabel = (due: string | undefined, overdue: boolean, now: number) => {
  if (overdue) return 'Overdue';

  if (!due) return undefined;

  const days = dueDays(due, now);

  if (days <= 0) return 'Today';

  if (days === 1) return 'Tomorrow';

  const { shortWeekday, monthDay } = frameFormats();

  return days < 7 ? shortWeekday.format(dayOf(due)) : monthDay.format(dayOf(due));
};

export const dueInText = (due: string | undefined, overdue: boolean, now: number) => {
  if (overdue) return 'Overdue';

  if (!due) return undefined;

  const days = dueDays(due, now);

  if (days <= 0) return 'Due today';

  if (days === 1) return 'Due tomorrow';

  if (days < 14) return `In ${days} days`;

  return `In ${Math.round(days / 7)} weeks`;
};

export const FRAME_DUE_CASES: readonly {
  due: string | undefined;
  overdue: boolean;
  today: string;
  label: string | undefined;
  long: string | undefined;
}[] = [
  { due: '2026-11-01', overdue: true, today: '2026-11-11', label: 'Overdue', long: 'Overdue' },
  { due: undefined, overdue: false, today: '2026-11-11', label: undefined, long: undefined },
  { due: '2026-11-10', overdue: false, today: '2026-11-11', label: 'Today', long: 'Due today' },
  { due: '2026-11-11', overdue: false, today: '2026-11-11', label: 'Today', long: 'Due today' },
  {
    due: '2026-11-12',
    overdue: false,
    today: '2026-11-11',
    label: 'Tomorrow',
    long: 'Due tomorrow',
  },
  { due: '2026-11-14', overdue: false, today: '2026-11-11', label: 'Sat', long: 'In 3 days' },
  { due: '2026-11-17', overdue: false, today: '2026-11-11', label: 'Tue', long: 'In 6 days' },
  { due: '2026-11-18', overdue: false, today: '2026-11-11', label: 'Nov 18', long: 'In 7 days' },
  { due: '2026-11-24', overdue: false, today: '2026-11-11', label: 'Nov 24', long: 'In 13 days' },
  { due: '2026-11-25', overdue: false, today: '2026-11-11', label: 'Nov 25', long: 'In 2 weeks' },
  { due: '2027-01-02', overdue: false, today: '2026-12-30', label: 'Sat', long: 'In 3 days' },
];

const periodOf = (date: Date) =>
  frameFormats()
    .period.formatToParts(date)
    .find((part) => part.type === 'dayPeriod')?.value;

const withPeriod = (date: Date) => frameFormats().clock.format(date);

export const clockText = (date: Date) =>
  frameFormats()
    .clock.formatToParts(date)
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim();

export const timeText = (date: Date, now: Date) =>
  periodOf(date) === periodOf(now) ? clockText(date) : withPeriod(date);

export const whenText = (date: Date, now: Date) => {
  const days = daysBetween(now, date);

  if (days === 0) return timeText(date, now);

  const time = withPeriod(date);

  if (days === 1) return `Tomorrow ${time}`;

  const { shortWeekday, monthDay } = frameFormats();

  return days > 1 && days < 7
    ? `${shortWeekday.format(date)} ${time}`
    : `${monthDay.format(date)} ${time}`;
};

export const sinceText = (date: Date, now: Date) =>
  daysBetween(now, date) === 0 ? withPeriod(date) : whenText(date, now);

export const momentText = (date: Date, now: Date, today = false) => {
  const days = daysBetween(now, date);
  const time = withPeriod(date);

  if (days === 0) return today ? `Today, ${time}` : time;

  if (days === -1) return `Yesterday, ${time}`;

  const { weekday, monthDay } = frameFormats();

  return days < -1 && days > -7
    ? `${weekday.format(date)}, ${time}`
    : `${monthDay.format(date)}, ${time}`;
};

export const spanText = (start: Date, end: Date | undefined) => {
  if (!end) return withPeriod(start);

  return periodOf(start) === periodOf(end)
    ? `${clockText(start)} to ${withPeriod(end)}`
    : `${withPeriod(start)} to ${withPeriod(end)}`;
};

export const dayNameText = (date: Date, now: Date) => {
  const days = daysBetween(now, date);

  if (days === 0) return 'Today';

  if (days === 1) return 'Tomorrow';

  const { weekday, longDate } = frameFormats();

  return days > 1 && days < 7 ? weekday.format(date) : longDate.format(date);
};

const span = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000));

  if (minutes < 60) return `${minutes} m`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours} h ${rest} m` : `${hours} h`;
};

export const untilText = (ms: number) => `in ${span(ms)}`;

export const lastedText = (ms: number) => span(ms);

export const agoText = (ms: number) => `${span(ms)} ago`;

// oxlint-disable-next-line visor/comments -- both suites read these in en-US
/** Local wall times, read in en-US by both the web's and Android's suites. */
export const FRAME_TIME_CASES: readonly {
  say: 'clock' | 'time' | 'when' | 'since' | 'moment' | 'today' | 'span' | 'dayName';
  at: string;
  now: string;
  end?: string;
  text: string;
}[] = [
  { say: 'clock', at: '2026-11-12T07:42:00', now: '2026-11-12T07:42:00', text: '7:42' },
  { say: 'clock', at: '2026-11-12T19:05:00', now: '2026-11-12T07:42:00', text: '7:05' },
  { say: 'time', at: '2026-11-12T09:30:00', now: '2026-11-12T07:42:00', text: '9:30' },
  { say: 'time', at: '2026-11-12T18:30:00', now: '2026-11-12T07:42:00', text: '6:30 PM' },
  { say: 'when', at: '2026-11-11T10:05:00', now: '2026-11-11T09:00:00', text: '10:05' },
  { say: 'when', at: '2026-11-11T12:21:00', now: '2026-11-11T09:00:00', text: '12:21 PM' },
  { say: 'when', at: '2026-11-12T00:21:00', now: '2026-11-11T23:00:00', text: 'Tomorrow 12:21 AM' },
  { say: 'when', at: '2026-11-13T09:00:00', now: '2026-11-11T23:00:00', text: 'Fri 9:00 AM' },
  { say: 'when', at: '2026-11-25T09:00:00', now: '2026-11-11T23:00:00', text: 'Nov 25 9:00 AM' },
  { say: 'since', at: '2026-11-12T07:05:00', now: '2026-11-12T09:00:00', text: '7:05 AM' },
  { say: 'since', at: '2026-11-11T19:30:00', now: '2026-11-12T09:00:00', text: 'Nov 11 7:30 PM' },
  { say: 'moment', at: '2026-11-13T16:57:00', now: '2026-11-13T18:00:00', text: '4:57 PM' },
  { say: 'today', at: '2026-11-13T13:12:00', now: '2026-11-13T18:00:00', text: 'Today, 1:12 PM' },
  {
    say: 'moment',
    at: '2026-11-12T19:30:00',
    now: '2026-11-13T18:00:00',
    text: 'Yesterday, 7:30 PM',
  },
  {
    say: 'moment',
    at: '2026-11-10T19:30:00',
    now: '2026-11-13T18:00:00',
    text: 'Tuesday, 7:30 PM',
  },
  { say: 'moment', at: '2026-11-03T07:05:00', now: '2026-11-13T18:00:00', text: 'Nov 3, 7:05 AM' },
  {
    say: 'span',
    at: '2026-11-12T09:00:00',
    now: '2026-11-12T07:42:00',
    end: '2026-11-12T10:30:00',
    text: '9:00 to 10:30 AM',
  },
  {
    say: 'span',
    at: '2026-11-12T11:00:00',
    now: '2026-11-12T07:42:00',
    end: '2026-11-12T13:00:00',
    text: '11:00 AM to 1:00 PM',
  },
  { say: 'span', at: '2026-11-12T15:00:00', now: '2026-11-12T07:42:00', text: '3:00 PM' },
  { say: 'dayName', at: '2026-11-12T15:00:00', now: '2026-11-12T09:00:00', text: 'Today' },
  { say: 'dayName', at: '2026-11-13T15:00:00', now: '2026-11-12T09:00:00', text: 'Tomorrow' },
  { say: 'dayName', at: '2026-11-16T15:00:00', now: '2026-11-12T09:00:00', text: 'Monday' },
  {
    say: 'dayName',
    at: '2026-11-20T15:00:00',
    now: '2026-11-12T09:00:00',
    text: 'Friday, November 20',
  },
];

export const FRAME_DURATION_CASES: readonly {
  say: 'until' | 'lasted' | 'ago';
  ms: number;
  text: string;
}[] = [
  { say: 'until', ms: 108 * 60_000, text: 'in 1 h 48 m' },
  { say: 'until', ms: 30_000, text: 'in 1 m' },
  { say: 'until', ms: 5 * 60_000, text: 'in 5 m' },
  { say: 'lasted', ms: 120 * 60_000, text: '2 h' },
  { say: 'ago', ms: 2 * 3_600_000, text: '2 h ago' },
];

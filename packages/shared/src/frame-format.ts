/**
 * A numeric reading with its unit, to one decimal at most: "71.4°" for a temperature, "50.9%",
 * and a space before any other unit, "1013.3 hPa". Anything that isn't a number stays as it is.
 * Both frames and Settings' previews show readings this way.
 */
export const readingText = (state: string, unit: string | undefined) => {
  const value = Number(state);

  if (state.trim() === '' || !Number.isFinite(value)) return unit ? `${state} ${unit}` : state;

  const shown = String(Math.round(value * 10) / 10);

  if (!unit) return shown;

  if (unit.startsWith('°')) return `${shown}°`;

  return unit === '%' ? `${shown}%` : `${shown} ${unit}`;
};

// Formatters cost far more to make than to use on the frame, so each is made once, when first used.
let formats: { weekday: Intl.DateTimeFormat; monthDay: Intl.DateTimeFormat } | undefined;

const dueFormats = () => {
  formats ??= {
    weekday: new Intl.DateTimeFormat(undefined, { weekday: 'short' }),
    monthDay: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }),
  };

  return formats;
};

// A local `YYYY-MM-DD` as local midnight.
const dayOf = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);

  return new Date(year, month - 1, day);
};

/** How many days from `now`'s to a local `YYYY-MM-DD` due date: 0 today, negative once past. */
export const dueDays = (due: string, now: number) => {
  const today = new Date(now);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return Math.round((dayOf(due).getTime() - midnight.getTime()) / 86_400_000);
};

/**
 * When a to-do is due, said the short way, as both frames and Settings show it: Overdue, Today,
 * Tomorrow, the weekday within a week, else the date, like Nov 27. None when it has no date.
 */
export const dueLabel = (due: string | undefined, overdue: boolean, now: number) => {
  if (overdue) return 'Overdue';

  if (!due) return undefined;

  const days = dueDays(due, now);

  if (days <= 0) return 'Today';

  if (days === 1) return 'Tomorrow';

  const { weekday, monthDay } = dueFormats();

  return days < 7 ? weekday.format(dayOf(due)) : monthDay.format(dayOf(due));
};

/**
 * `dueLabel`'s cases in US English, which the native port checks itself against: a to-do due
 * `due`, seen at noon on `today`.
 */
export const FRAME_DUE_CASES: readonly {
  due: string | undefined;
  overdue: boolean;
  today: string;
  label: string | undefined;
}[] = [
  { due: '2026-11-01', overdue: true, today: '2026-11-11', label: 'Overdue' },
  { due: undefined, overdue: false, today: '2026-11-11', label: undefined },
  { due: '2026-11-10', overdue: false, today: '2026-11-11', label: 'Today' },
  { due: '2026-11-11', overdue: false, today: '2026-11-11', label: 'Today' },
  { due: '2026-11-12', overdue: false, today: '2026-11-11', label: 'Tomorrow' },
  { due: '2026-11-14', overdue: false, today: '2026-11-11', label: 'Sat' },
  { due: '2026-11-17', overdue: false, today: '2026-11-11', label: 'Tue' },
  { due: '2026-11-18', overdue: false, today: '2026-11-11', label: 'Nov 18' },
  { due: '2027-01-02', overdue: false, today: '2026-12-30', label: 'Sat' },
];

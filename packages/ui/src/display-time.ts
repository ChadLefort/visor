const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** A moment, as an ISO string or epoch milliseconds, like "Nov 21, 4:32 PM". */
export const displayTime = (value: string | number) => {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? 'Unknown time' : dateTime.format(date);
};

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** A calendar date, like an all-day event's `2026-11-15`, in `displayTime`'s style: "Nov 15". */
export const displayDay = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);

  return Number.isNaN(date.getTime()) ? 'Unknown date' : day.format(date);
};

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });

const UNITS = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
] as const;

// "3 hr. ago" for lists, where the exact time matters less than how fresh it is.
export const relativeTime = (value: string, now = Date.now()) => {
  const time = new Date(value).getTime();

  if (Number.isNaN(time)) return 'Unknown time';

  const seconds = Math.round((time - now) / 1000);
  const unit = UNITS.find(([, size]) => Math.abs(seconds) >= size);

  return unit ? relative.format(Math.round(seconds / unit[1]), unit[0]) : 'just now';
};

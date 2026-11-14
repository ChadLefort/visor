export const SNOOZE_OPTIONS = [
  { id: 'hour', label: 'In 1 hour' },
  { id: 'four-hours', label: 'In 4 hours' },
  { id: 'workday', label: 'Next workday' },
  { id: 'week', label: 'Next week' },
] as const;

export type SnoozeOption = (typeof SNOOZE_OPTIONS)[number]['id'];

export const snoozeTime = (option: SnoozeOption, now = new Date()) => {
  if (option === 'hour') return new Date(now.getTime() + 3600_000);

  if (option === 'four-hours') return new Date(now.getTime() + 4 * 3600_000);

  const date = new Date(now);

  date.setHours(9, 0, 0, 0);

  if (option === 'week') {
    date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));

    return date;
  }

  do {
    date.setDate(date.getDate() + 1);
  } while (date.getDay() === 0 || date.getDay() === 6);

  return date;
};

export const localDateTime = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const parseLocalSnooze = (value: string, now = Date.now()) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return;

  const date = new Date(value);

  // Reject normalized dates and missing local times during a daylight-saving jump.
  if (!Number.isFinite(date.getTime()) || localDateTime(date) !== value || date.getTime() <= now) {
    return;
  }

  return date;
};

export const snoozeTimeLabel = (date: Date) =>
  date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

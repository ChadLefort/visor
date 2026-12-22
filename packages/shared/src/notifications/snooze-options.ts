export const localDateTime = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const SNOOZE_TIME_PROBLEM = 'Choose a valid date and time in the future.';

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

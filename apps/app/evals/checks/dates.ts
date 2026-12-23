export const TIME_ZONE = 'America/Chicago';

const dayOf = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });

const timeOf = (date: Date) =>
  date.toLocaleTimeString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });

const dateIn = (value: unknown) => {
  const date = typeof value === 'string' ? new Date(value) : undefined;

  return date && !Number.isNaN(date.getTime()) ? date : undefined;
};

export const onDay = (day: string, time?: string) => (value: unknown) => {
  const date = dateIn(value);

  return Boolean(date && dayOf(date) === day && (!time || timeOf(date) === time));
};

export const atTime = (time: string) => (value: unknown) => {
  const date = dateIn(value);

  return Boolean(date && timeOf(date) === time);
};

const daysAhead = (fits: (day: string, date: Date) => boolean) => {
  const now = Date.now();

  for (let ahead = 1; ahead <= 366; ahead += 1) {
    const date = new Date(now + ahead * 86_400_000);
    const day = dayOf(date);

    if (fits(day, date)) return day;
  }

  throw new Error('No day in the next year fits.');
};

export const nextDate = (monthAndDay: string) => daysAhead((day) => day.endsWith(monthAndDay));

export const nextWeekday = (weekday: string) =>
  daysAhead(
    (_day, date) =>
      date.toLocaleDateString('en-US', { timeZone: TIME_ZONE, weekday: 'long' }) === weekday,
  );

export const instant = (day: string, time: string) => {
  const guess = new Date(`${day}T${time}:00Z`);
  const shown = new Date(`${dayOf(guess)}T${timeOf(guess)}:00Z`);

  return new Date(guess.getTime() * 2 - shown.getTime()).toISOString();
};

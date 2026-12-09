const DAY = 86_400_000;

const dayNumber = (time: Date, timeZone: string) =>
  Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone }).format(time)) / DAY;

export const whenSaid = (value: string, now: Date, timeZone: string) => {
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

const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export const displayTime = (value: string | number) => {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? 'Unknown time' : dateTime.format(date);
};

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export const displayClock = (value: string | number) => {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? 'Unknown time' : clock.format(date);
};

const hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

export const displayHour = (value: number) => hour.format(new Date(value));

export const elapsedText = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

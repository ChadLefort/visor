const format = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export const shortTime = (at: string) => {
  const date = new Date(at);

  return Number.isNaN(date.getTime()) ? 'Unknown time' : format.format(date);
};

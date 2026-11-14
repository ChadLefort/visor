// Kept apart from `format.ts`, which the idle page loads: only the device screens say these.
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const midnight = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/**
 * A moment that came today or in the past week, said with its time in full: "4:57 PM", with
 * `today` "Today, 4:57 PM"; "Yesterday, 7:30 PM", "Tuesday, 7:30 PM", and "Nov 3, 7:30 PM" before.
 */
export const momentText = (date: Date, now: Date, today = false) => {
  const days = Math.round((midnight(date) - midnight(now)) / 86_400_000);
  const time = clock.format(date);

  if (days === 0) return today ? `Today, ${time}` : time;

  if (days === -1) return `Yesterday, ${time}`;

  return days < -1 && days > -7
    ? `${weekday.format(date)}, ${time}`
    : `${monthDay.format(date)}, ${time}`;
};

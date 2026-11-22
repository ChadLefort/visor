/** The hours a greeting turns to afternoon and to evening, in local time. */
export const GREETING_HOURS = { afternoon: 12, evening: 17 } as const;

/** The part of the day a greeting names at a local hour. */
export const dayPart = (hour: number) => {
  if (hour < GREETING_HOURS.afternoon) return 'Morning';

  return hour < GREETING_HOURS.evening ? 'Afternoon' : 'Evening';
};

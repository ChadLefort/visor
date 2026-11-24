export const GREETING_HOURS = { afternoon: 12, evening: 17 } as const;

export const dayPart = (hour: number) => {
  if (hour < GREETING_HOURS.afternoon) return 'Morning';

  return hour < GREETING_HOURS.evening ? 'Afternoon' : 'Evening';
};

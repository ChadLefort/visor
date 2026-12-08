const KEPT_DAYS = 14;

export const linkDayChat = (days: Record<string, string>, day: string, chat: string) => {
  days[day] = chat;

  for (const old of Object.keys(days).sort().slice(0, -KEPT_DAYS)) delete days[old];
};

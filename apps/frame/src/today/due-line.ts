import { dueLabel } from '@visor/shared/frame-format';

import { dueInText, localDateKey, shortDateText, weekdayText } from '../time/format';

// Kept out of `time/format.ts`, which the idle page loads first, since only Today's to-dos say it.

const DAY = 86_400_000;

const dayOf = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number);

  return new Date(year, month - 1, day);
};

/**
 * When a to-do is due, under its title: "Overdue", "Today", "Tomorrow" or "Friday" this week,
 * then "Fri, Nov 27 · in 2 weeks".
 */
export const dueLineText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue || !due) return dueLabel(due, overdue, now.getTime());

  const days = Math.round((dayOf(due).getTime() - dayOf(localDateKey(now)).getTime()) / DAY);

  if (days <= 1) return dueLabel(due, overdue, now.getTime());

  if (days < 7) return weekdayText(dayOf(due));

  return `${shortDateText(dayOf(due))} · ${dueInText(due, overdue, now)?.toLowerCase()}`;
};

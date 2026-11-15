import { dueDays, dueLabel } from '@visor/shared/frame-format';

import { dueInText, fromKey, shortDateText, weekdayText } from '../time/format';

// Kept out of `time/format.ts`, which the idle page loads first, since only Today's to-dos say it.

/**
 * When a to-do is due, under its title: "Overdue", "Today", "Tomorrow" or "Friday" this week,
 * then "Fri, Nov 27 · in 2 weeks".
 */
export const dueLineText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue || !due) return dueLabel(due, overdue, now.getTime());

  const days = dueDays(due, now.getTime());

  if (days <= 1) return dueLabel(due, overdue, now.getTime());

  if (days < 7) return weekdayText(fromKey(due));

  return `${shortDateText(fromKey(due))} · ${dueInText(due, overdue, now)?.toLowerCase()}`;
};

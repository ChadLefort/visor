import { dueDays, dueInText, dueLabel } from '@visor/frame-shared/devices/format';

import { fromKey, shortDateText, weekdayText } from '../time/format';

// Kept out of `time/format.ts`, which the idle page loads first, since only Today's todos say it.

export const dueLineText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue || !due) return dueLabel(due, overdue, now.getTime());

  const days = dueDays(due, now.getTime());

  if (days <= 1) return dueLabel(due, overdue, now.getTime());

  if (days < 7) return weekdayText(fromKey(due));

  return `${shortDateText(fromKey(due))} · ${dueInText(due, overdue, now.getTime())?.toLowerCase()}`;
};

import { dayOf, dueDays, dueInText, dueLabel } from '@visor/frame-shared/devices/format';

import { shortDateText, weekdayText } from '../time/format';

export const dueLineText = (due: string | undefined, overdue: boolean, now: Date) => {
  if (overdue || !due) return dueLabel(due, overdue, now.getTime());

  const days = dueDays(due, now.getTime());

  if (days <= 1) return dueLabel(due, overdue, now.getTime());

  if (days < 7) return weekdayText(dayOf(due));

  return `${shortDateText(dayOf(due))} · ${dueInText(due, overdue, now.getTime())?.toLowerCase()}`;
};

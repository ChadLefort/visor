import type { PlanningEvent } from '@visor/shared/todos/planning';

const pad = (value: number) => String(value).padStart(2, '0');

// The day a moment falls on where the owner is, read with Date so a chat's chips don't load the
// calendar's date library before the page renders.
const localDay = (at: Date) => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

export const eventSearch = ({
  id,
  start,
  allDay,
}: Pick<PlanningEvent, 'id' | 'start' | 'allDay'>) => ({
  event: id,
  date: allDay ? start : localDay(new Date(start)),
});

import { displayTime } from '@visor/shared/time/display-time';
import type { PlanningEvent } from '@visor/shared/todos/planning';

export const eventTime = ({ allDay, start }: Pick<PlanningEvent, 'allDay' | 'start'>) =>
  allDay ? `${start} · All day` : displayTime(start);

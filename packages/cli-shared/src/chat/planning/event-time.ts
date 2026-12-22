import type { PlanningEvent } from '@visor/shared/todos/planning';

import { shortTime } from '../window/short-time';

export const eventTime = ({ allDay, start }: Pick<PlanningEvent, 'allDay' | 'start'>) =>
  allDay ? `${start} · All day` : shortTime(start);

import { CALENDAR_EVENT_ID } from '@visor/shared/calendar/calendar';
import { CronContextSchema } from '@visor/shared/crons/crons';
import { TODO_ID } from '@visor/shared/todos/todo-list';
import * as z from 'zod/mini';

export const PlanningSourcesSchema = z.pipe(
  z.strictObject({
    todoIds: CronContextSchema.shape.todoIds.check(
      z.refine((ids) => !ids || ids.every((id) => TODO_ID.test(id))),
    ),
    eventIds: CronContextSchema.shape.eventIds.check(
      z.refine((ids) => !ids || ids.every((id) => CALENDAR_EVENT_ID.test(id))),
    ),
  }),
  z.transform(({ todoIds, eventIds }) => ({
    ...(todoIds === undefined ? {} : { todoIds }),
    ...(eventIds === undefined ? {} : { eventIds }),
  })),
);

export type PlanningSources = z.infer<typeof PlanningSourcesSchema>;

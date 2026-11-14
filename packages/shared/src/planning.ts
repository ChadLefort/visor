import * as z from 'zod/mini';

import { CALENDAR_EVENT_ID, type CalendarEvent } from './calendar';
import { TODO_ID } from './todo-list';

export const PlanningSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('todo'), id: z.string().check(z.regex(TODO_ID)) }),
  z.strictObject({ kind: z.literal('event'), id: z.string().check(z.regex(CALENDAR_EVENT_ID)) }),
]);

export type PlanningSource = z.infer<typeof PlanningSourceSchema>;

/** A to-do as a conversation's linked context lists it. */
export const PlanningTodoSchema = z.object({
  id: z.string().check(z.regex(TODO_ID)),
  title: z.string().check(z.maxLength(300)),
  dueAt: z.optional(z.iso.datetime({ offset: true })),
  completed: z.boolean(),
});

export type PlanningTodo = z.infer<typeof PlanningTodoSchema>;

/** An event as a conversation's linked context lists it: an all-day one's start is its date. */
export const PlanningEventSchema = z.object({
  id: z.string().check(z.maxLength(100)),
  title: z.string().check(z.maxLength(300)),
  start: z.string().check(z.maxLength(50)),
  end: z.string().check(z.maxLength(50)),
  allDay: z.boolean(),
  timeZone: z.string().check(z.maxLength(100)),
});

export type PlanningEvent = z.infer<typeof PlanningEventSchema>;

/** An event as linked context lists it, with an all-day one in UTC dates. */
export const planningEvent = ({ id, title, time }: CalendarEvent): PlanningEvent => ({
  id,
  title,
  start: time.kind === 'timed' ? time.start : time.startDate,
  end: time.kind === 'timed' ? time.end : time.endDate,
  allDay: time.kind === 'all-day',
  timeZone: time.kind === 'timed' ? time.timeZone : 'UTC',
});

export const LinkedPlanningSchema = z.object({
  todos: z.array(PlanningTodoSchema).check(z.maxLength(100)),
  events: z.array(PlanningEventSchema).check(z.maxLength(100)),
});

export type LinkedPlanning = z.infer<typeof LinkedPlanningSchema>;

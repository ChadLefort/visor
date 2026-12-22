import { CalendarEventSchema } from '@visor/shared/calendar/calendar';
import { CalendarSourcesSchema } from '@visor/shared/calendar/calendar-sources';
import { nearbyRange, nearestEvents } from '@visor/shared/link-picker/nearby-events';
import { planningEvent } from '@visor/shared/todos/planning';
import type { Todo } from '@visor/shared/todos/todo-list';
import * as z from 'zod/mini';

import { useRead, useReadQuery } from '../backend/useRead';
import { PLANNING } from './usePlanning';

const EventsSchema = z.array(CalendarEventSchema);

export const useNearbyEvents = (wanted: boolean) => {
  const { data, isFetching, error } = useReadQuery({
    name: 'events',
    path: `/api/calendar/sources?${new URLSearchParams(nearbyRange())}`,
    schema: CalendarSourcesSchema,
    wanted,
  });

  return { items: nearestEvents(data?.events ?? []), isFetching, error };
};

export const useTodoEvents = ({ id }: Todo) =>
  useRead({
    name: PLANNING.todo,
    path: `/api/calendar/todos/${id}`,
    schema: EventsSchema,
    wanted: true,
  })?.map(planningEvent) ?? [];

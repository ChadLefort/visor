import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { CalendarEventSchema } from '@visor/shared/calendar/calendar';
import { CalendarSourcesSchema } from '@visor/shared/calendar/calendar-sources';
import { nearbyRange, nearestEvents } from '@visor/shared/link-picker/nearby-events';
import { planningEvent } from '@visor/shared/todos/planning';
import type { Todo } from '@visor/shared/todos/todo-list';
import * as z from 'zod/mini';

import { useRead, useReadQuery } from '../backend/useRead';

const EventsSchema = z.array(CalendarEventSchema);

export const useNearbyEvents = (wanted: boolean) => {
  const { data, isFetching, error } = useReadQuery({
    path: withQuery(API_PATHS.calendarSources, nearbyRange()),
    schema: CalendarSourcesSchema,
    wanted,
  });

  return { items: nearestEvents(data?.events ?? []), isFetching, error };
};

export const useTodoEvents = ({ id }: Todo) =>
  useRead({
    path: apiPath('todoEvents', { id }),
    schema: EventsSchema,
  })?.map(planningEvent) ?? [];

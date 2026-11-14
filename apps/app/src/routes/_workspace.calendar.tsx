import { createFileRoute } from '@tanstack/react-router';
import { TODO_ID } from '@visor/shared/todo-list';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { CalendarPage } from '@/web/calendar/CalendarPage';

export const Route = createFileRoute('/_workspace/calendar')({
  component: CalendarPage,
  validateSearch: searchSchema({
    date: param(z.iso.date()),
    view: param(z.enum(['month', 'week', 'agenda'])),
    event: param(z.string().check(z.minLength(1), z.maxLength(200))),
    /** A Home Assistant event, which opens read-only. */
    home: param(z.string().check(z.minLength(1), z.maxLength(1100))),
    /** A Google event, which opens read-only too. */
    google: param(z.string().check(z.minLength(1), z.maxLength(1100))),
    todo: param(z.string().check(z.regex(TODO_ID))),
  }),
});

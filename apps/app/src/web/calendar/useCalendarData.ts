import { today } from '@internationalized/date';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import { calendarRange } from '@visor/shared/calendar/calendar-view';
import type { CalendarView } from '@visor/shared/calendar/calendar-view';
import type { PlannedItem } from '@visor/shared/calendar/planned';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';

import { useDashboard } from '~/web/data/dashboard';

import { isShown, useHidden } from './calendar-filter';
import { calendarItems, lookFinder, selectedDate } from './calendar-items';
import type { CalendarItem } from './calendar-items';
import { useCalendarEvent, useCalendarEvents, useCalendars, usePlannedItems } from './hooks';
import { useReadable } from './useReadable';

// Phones show the agenda unless asked for the month; they have no week view.
const calendarView = (view: CalendarView | undefined, mobile: boolean): CalendarView =>
  mobile ? (view === 'month' ? 'month' : 'agenda') : (view ?? 'month');

const filterCalendars = (calendars: CalendarInfo[]) =>
  calendars.filter((calendar) => calendar.source !== 'pi' && !calendar.hidden);

const filterSchedules = (
  dashboard: Dashboard | undefined,
  items: CalendarItem[],
  hidden: Set<string>,
) => {
  const offered = new Set([
    ...hidden,
    ...items.flatMap((item) => (item.kind === 'run' ? [item.cron] : [])),
  ]);

  return (dashboard?.crons ?? []).filter((cron) => offered.has(cron.id));
};

const linkableConversations = (dashboard: Dashboard | undefined) => {
  const seen = new Set<string>();

  return conversationsOf(dashboard).filter((item) => {
    if (seen.has(item.key)) return false;

    seen.add(item.key);

    return true;
  });
};

type CalendarSearch = {
  date?: string;
  view?: CalendarView;
  event?: string;
  home?: string;
  google?: string;
  todo?: string;
};

const NO_EVENTS = { events: [], home: [] };
const NO_PLANNED: PlannedItem[] = [];
const NO_CALENDARS: CalendarInfo[] = [];

export const useCalendarData = () => {
  const search = useSearch({ from: '/_workspace/calendar' });
  const navigate = useNavigate({ from: '/calendar' });
  const dashboard = useDashboard();
  const timeZone = localTimeZone();
  const mobile = useIsMobile();
  const date = selectedDate(search.date, today(timeZone));
  const view = calendarView(search.view, mobile);
  const range = calendarRange(date, view);

  const read = { start: range.start.toString(), end: range.end.toString(), timeZone };
  const events = useCalendarEvents(read);
  const planned = usePlannedItems(read, dashboard.dataUpdatedAt);

  const selected = useCalendarEvent(search.event);

  const hidden = useHidden();
  const calendars = useCalendars().data?.calendars ?? NO_CALENDARS;
  const readable = useReadable();

  const all = calendarItems(
    events.data ?? NO_EVENTS,
    planned.data ?? NO_PLANNED,
    range.start,
    range.end,
    timeZone,
    calendars,
    readable,
  );

  const items = all.filter(isShown(hidden));
  const schedules = filterSchedules(dashboard.data, all, hidden.crons);
  const home = events.data?.home.find((event) => event.id === search.home);
  const google = events.data?.google?.find((event) => event.id === search.google);

  const todos = (dashboard.data?.todos ?? []).map(({ id, title, series, completedAt }) => ({
    id,
    title,
    ...(series ? { series } : {}),
    ...(completedAt ? { completedAt } : {}),
  }));

  const conversations = linkableConversations(dashboard.data);

  const change = (next: CalendarSearch) => {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  };

  return {
    search,
    dashboard,
    timeZone,
    date,
    view,
    events,
    planned,
    selected,
    home,
    google,
    calendars,
    lookOf: lookFinder(calendars, readable),
    filterCalendars: filterCalendars(calendars),
    items,
    schedules,
    todos,
    conversations,
    change,
  };
};

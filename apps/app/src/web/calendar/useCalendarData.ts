import { today } from '@internationalized/date';
import { useNavigate, useSearch } from '@tanstack/react-router';
import type { CalendarInfo } from '@visor/shared/calendar-sources';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { useIsMobile } from '@visor/ui/useIsMobile';

import { useDashboard } from '~/web/data/dashboard';
import { browserTimeZone } from '~/web/shared/time-zone';

import { isShown, useHidden } from './calendar-filter';
import {
  type CalendarItem,
  calendarItems,
  calendarRange,
  type CalendarView,
  lookFinder,
  selectedDate,
} from './calendar-items';
import { useCalendarEvent, useCalendarEvents, useCalendars } from './hooks';
import { useReadable } from './useReadable';

// Phones show the agenda unless asked for the month; they have no week view.
const calendarView = (view: CalendarView | undefined, mobile: boolean): CalendarView =>
  mobile ? (view === 'month' ? 'month' : 'agenda') : (view ?? 'month');

// The filter offers Home Assistant's and Google's calendars that Settings shows.
const filterCalendars = (calendars: CalendarInfo[]) =>
  calendars.filter((calendar) => calendar.source !== 'pi' && !calendar.hidden);

// The crons the filter offers: those with runs in range, and hidden ones, so each can come back.
const filterSchedules = (
  dashboard: Dashboard | undefined,
  items: CalendarItem[],
  hidden: Set<string>,
) => {
  const offered = new Set([
    ...hidden,
    ...items.flatMap((item) => (item.kind === 'run' ? [item.cron.id] : [])),
  ]);

  return (dashboard?.crons ?? []).filter((cron) => offered.has(cron.id));
};

// Tickets and chats an event can link, each once.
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
const NO_CALENDARS: CalendarInfo[] = [];

export const useCalendarData = () => {
  const search = useSearch({ from: '/_workspace/calendar' });
  const navigate = useNavigate({ from: '/calendar' });
  const dashboard = useDashboard();
  const timeZone = browserTimeZone();
  const mobile = useIsMobile();
  const date = selectedDate(search.date, today(timeZone));
  const view = calendarView(search.view, mobile);
  const range = calendarRange(date, view);

  const events = useCalendarEvents({
    start: range.start.toString(),
    end: range.end.toString(),
    timeZone,
  });

  const selected = useCalendarEvent(search.event);

  const hidden = useHidden();
  const calendars = useCalendars().data?.calendars ?? NO_CALENDARS;
  const readable = useReadable();

  const all = calendarItems(
    events.data ?? NO_EVENTS,
    dashboard.data,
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

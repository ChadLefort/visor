import { calendarHidden } from '@visor/shared/calendar-sources';
import { hasFields, isStringList, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import type { CalendarItem } from './calendar-items';

/** The kinds the filter offers; Home Assistant and Google events go by their own calendars. */
export const FILTER_KINDS = ['event', 'todo', 'snoozed', 'run'] as const;

export type FilterKind = (typeof FILTER_KINDS)[number];

/**
 * What the calendar leaves out on this device: kinds of item, calendars by key, or a whole source by
 * its name as Settings does, and crons by id.
 */
type CalendarFilter = { kinds: FilterKind[]; calendars: string[]; crons: string[] };

const isFilterKind = (value: unknown): value is FilterKind =>
  FILTER_KINDS.some((kind) => kind === value);

const calendarFilter = persistedStore<CalendarFilter>({
  key: 'visor:calendar:filter',
  defaults: { kinds: [], calendars: [], crons: [] },
  accept: (value): value is CalendarFilter =>
    hasFields<CalendarFilter>(value, {
      kinds: (field) => Array.isArray(field) && field.every(isFilterKind),
      calendars: isStringList,
      crons: isStringList,
    }),
});

export const useHidden = () => {
  const { kinds, calendars, crons } = useStore(calendarFilter);

  return { kinds: new Set<string>(kinds), calendars: new Set(calendars), crons: new Set(crons) };
};

// Hidden itself, or with its whole source, as Settings reads it.
const calendarOut = (calendars: ReadonlySet<string>, item: CalendarItem) => {
  if (item.kind === 'home')
    return calendarHidden(calendars, 'home-assistant', item.event.calendar.id);

  return item.kind === 'google' && calendarHidden(calendars, 'google', item.event.calendar.id);
};

export const isShown =
  ({ kinds, calendars, crons }: ReturnType<typeof useHidden>) =>
  (item: CalendarItem) =>
    !kinds.has(item.kind) &&
    !calendarOut(calendars, item) &&
    !(item.kind === 'run' && crons.has(item.cron.id));

// What a list doesn't offer, like a cron outside the range on screen, stays as it was.
const hiddenAfter = <T extends string>(hidden: T[], offered: T[], shown: string[]) => {
  const offers = new Set<string>(offered);
  const keeps = new Set(shown);

  return [...hidden.filter((id) => !offers.has(id)), ...offered.filter((id) => !keeps.has(id))];
};

export const showKinds = (offered: FilterKind[], shown: string[]) =>
  calendarFilter.setState({ kinds: hiddenAfter(latest(calendarFilter).kinds, offered, shown) });

/** Shows these of a source's calendars; any change to them ends hiding the source as a whole. */
export const showCalendars = (source: string, offered: string[], shown: string[]) =>
  calendarFilter.setState({
    calendars: hiddenAfter(
      latest(calendarFilter).calendars.filter((key) => key !== source),
      offered,
      shown,
    ),
  });

export const showCrons = (offered: string[], shown: string[]) =>
  calendarFilter.setState({ crons: hiddenAfter(latest(calendarFilter).crons, offered, shown) });

export const showAll = () => calendarFilter.setState({ kinds: [], calendars: [], crons: [] });

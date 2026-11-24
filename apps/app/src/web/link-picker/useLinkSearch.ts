import { getLocalTimeZone, today } from '@internationalized/date';
import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { JIRA_KEY } from '@visor/shared/jira-panel';
import { type PlanningEvent, planningEvent } from '@visor/shared/planning';
import {
  EVENTS_AFTER,
  EVENTS_BEFORE,
  SEARCH_MIN,
  SEARCH_WAIT,
  SUGGESTED,
} from '@visor/shared/search';

import { calendarEventsOptions } from '@/web/calendar/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import { pullsOptions, searchPullsOptions, ticketPullsOptions } from '@/web/github/queries';
import { searchOptions } from '@/web/jira/queries';
import { useBoardIssuesOptions } from '@/web/jira/useBoardIssues';

import type { PullResult, TicketResult } from './link-choice';

const eventRange = () => {
  const day = today(getLocalTimeZone());

  return {
    start: day.subtract({ days: EVENTS_BEFORE }).toString(),
    end: day.add({ days: EVENTS_AFTER }).toString(),
    timeZone: getLocalTimeZone(),
  };
};

// Visor's own events, which are the ones that keep links, nearest to now first.
const nearestEvents = (events: PlanningEvent[]) => {
  const now = Date.now();
  const distance = (event: PlanningEvent) => Math.abs(Date.parse(event.start) - now);

  return events.toSorted((a, b) => distance(a) - distance(b));
};

const useEvents = (enabled: boolean) => {
  const events = useQuery({
    ...calendarEventsOptions(eventRange()),
    enabled,
    refetchInterval: false,
  });

  const listed = events.data?.events.map(planningEvent) ?? [];

  return { events: nearestEvents(listed), searching: enabled && events.isPending };
};

const typedKey = (term: string) => {
  const key = term.toUpperCase();

  return JIRA_KEY.test(key) ? key : '';
};

/** Every pull request naming a typed Jira key, so a ticket's PRs link together, else a search's first few. */
const usePullSearch = (searched: string, withPulls: boolean) => {
  const key = withPulls ? typedKey(searched) : '';

  const named = useQuery({
    ...ticketPullsOptions(key),
    enabled: Boolean(key),
    refetchInterval: false,
  });

  const found = useQuery(searchPullsOptions(withPulls && !key ? searched : ''));

  return key
    ? { pulls: named.data, fetching: named.isFetching }
    : { pulls: found.data?.slice(0, SUGGESTED), fetching: found.isFetching };
};

/** Without `pulls`, GitHub is asked nothing. */
const useWorkSearch = (query: string, enabled: boolean, withPulls: boolean) => {
  const [term] = useDebouncedValue(query.trim(), { wait: SEARCH_WAIT });
  const searched = enabled && term.length >= SEARCH_MIN ? term : '';
  const board = useQuery({ ...useBoardIssuesOptions(), enabled: enabled && !searched });
  const mine = useQuery({ ...pullsOptions, enabled: enabled && withPulls && !searched });
  const issues = useQuery({ ...searchOptions(searched), placeholderData: keepPreviousData });
  const found = usePullSearch(searched, withPulls);
  const tickets: TicketResult[] = (searched ? issues.data : board.data)?.slice(0, SUGGESTED) ?? [];

  const pulls: PullResult[] =
    (searched ? found.pulls : mine.data?.authored.slice(0, SUGGESTED)) ?? [];

  const working =
    term !== query.trim() || (searched ? issues.isFetching || found.fetching : board.isPending);

  return { tickets, pulls, searching: working };
};

const useProjects = (enabled: boolean) =>
  useDashboardPart((dashboard) => dashboard.projects, enabled).data ?? [];

type SearchOffer = { work: boolean; pulls: boolean; events: boolean; projects: boolean };

/** Searches only the kinds `offer` names; `linkGroups` shows only those. */
export const useLinkSearch = (query: string, offer: SearchOffer) => {
  const work = useWorkSearch(query, offer.work, offer.pulls);
  const events = useEvents(offer.events);

  return {
    tickets: work.tickets,
    pulls: work.pulls,
    events: events.events,
    projects: useProjects(offer.projects),
    searching: (offer.work && work.searching) || events.searching,
  };
};

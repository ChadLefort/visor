import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { PullResult, TicketResult } from '@visor/shared/link-picker/link-choice';
import { typedKey } from '@visor/shared/link-picker/link-groups';
import { nearbyRange, nearestEvents } from '@visor/shared/link-picker/nearby-events';
import { SEARCH_MIN, SEARCH_WAIT, SUGGESTED } from '@visor/shared/search';

import { calendarEventsOptions } from '~/web/calendar/hooks';
import { useDashboardPart } from '~/web/data/dashboard';
import { pullsOptions, searchPullsOptions, ticketPullsOptions } from '~/web/github/queries';
import { useBoardChoice } from '~/web/jira/board-choice';
import { searchOptions, suggestionsOptions } from '~/web/jira/queries';

const useEvents = (enabled: boolean) => {
  const events = useQuery({
    ...calendarEventsOptions(nearbyRange()),
    enabled,
    refetchInterval: false,
  });

  return {
    events: nearestEvents(events.data?.events ?? []),
    searching: enabled && events.isPending,
  };
};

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

const useWorkSearch = (query: string, enabled: boolean, withPulls: boolean) => {
  const [term] = useDebouncedValue(query.trim(), { wait: SEARCH_WAIT });
  const searched = enabled && term.length >= SEARCH_MIN ? term : '';

  const suggested = useQuery({
    ...suggestionsOptions(useBoardChoice()),
    enabled: enabled && !searched,
  });

  const mine = useQuery({ ...pullsOptions, enabled: enabled && withPulls && !searched });
  const issues = useQuery({ ...searchOptions(searched), placeholderData: keepPreviousData });
  const found = usePullSearch(searched, withPulls);

  const tickets: TicketResult[] =
    (searched ? issues.data : suggested.data)?.slice(0, SUGGESTED) ?? [];

  const pulls: PullResult[] =
    (searched ? found.pulls : mine.data?.authored.slice(0, SUGGESTED)) ?? [];

  const working =
    term !== query.trim() || (searched ? issues.isFetching || found.fetching : suggested.isPending);

  return { tickets, pulls, searching: working };
};

const useProjects = (enabled: boolean) =>
  useDashboardPart((dashboard) => dashboard.projects, enabled).data ?? [];

type SearchOffer = { work: boolean; pulls: boolean; events: boolean; projects: boolean };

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

import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { GithubPullSchema, GithubPullsSchema } from '@visor/shared/github/github';
import { JiraIssueSchema } from '@visor/shared/jira/jira-panel';
import { typedKey } from '@visor/shared/link-picker/link-groups';
import type { FoundLinks, LinkItem } from '@visor/shared/link-picker/link-groups';
import { offered } from '@visor/shared/link-picker/offer';
import type { LinkOffer } from '@visor/shared/link-picker/offer';
import { SEARCH_MIN, SEARCH_WAIT, SUGGESTED } from '@visor/shared/search';
import * as z from 'zod/mini';

import { useProjects } from '../backend/live';
import { useRead, useReadQuery } from '../backend/useRead';
import { useSearch } from '../backend/useSearch';
import { useNearbyEvents } from '../planning/useEvents';

const IssuesSchema = z.array(JiraIssueSchema);
const PullListSchema = z.array(GithubPullSchema);

const MY_PULLS = { path: API_PATHS.pulls, schema: GithubPullsSchema };

export const useMyPulls = (wanted: boolean) => useRead({ ...MY_PULLS, wanted })?.authored ?? [];

const pullSearch = (term: string) => {
  const key = typedKey(term);

  return key ? apiPath('ticketPulls', { key }) : withQuery(API_PATHS.searchPulls, { q: term });
};

const useTickets = (wanted: boolean, term: string) => {
  const suggested = useReadQuery({
    path: API_PATHS.jiraSuggestions,
    schema: IssuesSchema,
    wanted,
  });

  const found = useSearch({
    path: wanted && term ? withQuery(API_PATHS.searchJira, { q: term }) : undefined,
    schema: IssuesSchema,
    wait: SEARCH_WAIT,
  });

  return term ? found : suggested;
};

const usePulls = (wanted: boolean, term: string) => {
  const mine = useReadQuery({ ...MY_PULLS, wanted });

  const found = useSearch({
    path: wanted && term ? pullSearch(term) : undefined,
    schema: PullListSchema,
    wait: SEARCH_WAIT,
  });

  const { isFetching, error, isPlaceholderData } = term ? found : mine;

  return {
    data: term ? found.data : mine.data?.authored,
    isFetching,
    error,
    isPlaceholderData,
  };
};

export const useLinkSearch = (offer: LinkOffer, query: string) => {
  const kinds = new Set(offered(offer).map(({ kind }) => kind));
  const typed = query.trim();
  const term = typed.length >= SEARCH_MIN ? typed : '';
  const tickets = useTickets(kinds.has('ticket'), term);
  const pulls = usePulls(kinds.has('pull'), term);
  const events = useNearbyEvents(kinds.has('event'));

  const found: FoundLinks = {
    tickets: tickets.data?.slice(0, SUGGESTED) ?? [],
    pulls: pulls.data?.slice(0, SUGGESTED) ?? [],
    events: events.items,
    projects: useProjects(),
  };

  const isOld = (item: LinkItem) =>
    (item.kind === 'ticket' && tickets.isPlaceholderData && found.tickets.includes(item.ticket)) ||
    (item.kind === 'pull' && pulls.isPlaceholderData && found.pulls.includes(item.pull));

  return {
    found,
    isOld,
    searching: tickets.isFetching || pulls.isFetching || events.isFetching,
    error: tickets.error ?? pulls.error ?? events.error,
  };
};

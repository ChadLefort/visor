import { getLocalTimeZone, today } from '@internationalized/date';
import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type GithubPull, PULL_REQUEST_URL } from '@visor/shared/github';
import { JIRA_KEY, type JiraIssue } from '@visor/shared/jira-panel';
import { WebUrlsSchema } from '@visor/shared/links';
import { type PlanningEvent, planningEvent, type PlanningTodo } from '@visor/shared/planning';
import * as z from 'zod/mini';

import { calendarEventsOptions } from '@/web/calendar/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import { pullsOptions, searchPullsOptions } from '@/web/github/queries';
import { searchOptions } from '@/web/jira/queries';
import { useBoardIssuesOptions } from '@/web/jira/useBoardIssues';

/**
 * What the link picker links: a Jira ticket, a pull request, a to-do, an event, a chat, one of this
 * instance's projects by its folder, or a web link.
 */
export type LinkChoice =
  | { kind: 'ticket'; key: string; summary?: string }
  | { kind: 'pull'; url: string; number: number }
  | { kind: 'todo'; item: PlanningTodo }
  | { kind: 'event'; item: PlanningEvent }
  | { kind: 'chat'; key: string; summary: string }
  | { kind: 'project'; path: string; name: string }
  | { kind: 'url'; url: string };

export type LinkKind = LinkChoice['kind'];

// Each search costs a Jira request or a gh process, so it waits for a pause and a few letters, as
// the palette's does.
const SEARCH_WAIT = 300;
const SEARCH_MIN = 2;
const SUGGESTED = 8;
// Events a link is likely to mean: the last month's and the next three months'.
const EVENTS_BEFORE = 30;
const EVENTS_AFTER = 90;

export type TicketResult = Pick<JiraIssue, 'key' | 'summary'> &
  Partial<Pick<JiraIssue, 'status' | 'statusCategory'>>;

export type PullResult = Pick<GithubPull, 'url' | 'number' | 'repository' | 'title'> &
  Partial<Pick<GithubPull, 'state' | 'draft' | 'review' | 'mergeable' | 'checks'>>;

// A key or a pull request URL pasted whole links as it is, even when search can't find it.
const typedTicket = (query: string, tickets: TicketResult[]): TicketResult[] =>
  JIRA_KEY.test(query) && !tickets.some(({ key }) => key === query)
    ? [{ key: query, summary: '' }]
    : [];

const typedPull = (query: string, pulls: PullResult[]): PullResult[] => {
  const match = PULL_REQUEST_URL.exec(query);

  if (!match || pulls.some(({ url }) => url === query)) return [];

  return [
    { url: query, number: Number(match[3]), repository: `${match[1]}/${match[2]}`, title: '' },
  ];
};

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

/** Events for the link picker, read only when it offers them. */
const useEvents = (enabled: boolean) => {
  const events = useQuery({
    ...calendarEventsOptions(eventRange()),
    enabled,
    refetchInterval: false,
  });

  const listed = events.data?.events.map(planningEvent) ?? [];

  return { events: enabled ? nearestEvents(listed) : [], searching: enabled && events.isPending };
};

/**
 * Tickets and pull requests, when the picker offers them: the board and your PRs, or a search's.
 * Without `pulls` it asks GitHub nothing.
 */
const useWorkSearch = (query: string, enabled: boolean, withPulls: boolean) => {
  const [term] = useDebouncedValue(query.trim(), { wait: SEARCH_WAIT });
  const searched = enabled && term.length >= SEARCH_MIN ? term : '';
  const board = useQuery({ ...useBoardIssuesOptions(), enabled: enabled && !searched });
  const mine = useQuery({ ...pullsOptions, enabled: enabled && withPulls && !searched });
  const issues = useQuery({ ...searchOptions(searched), placeholderData: keepPreviousData });
  const found = useQuery(searchPullsOptions(withPulls ? searched : ''));
  const tickets: TicketResult[] = (searched ? issues.data : board.data)?.slice(0, SUGGESTED) ?? [];

  const pulls: PullResult[] =
    (searched ? found.data : mine.data?.authored)?.slice(0, SUGGESTED) ?? [];

  const typed = query.trim();

  const working =
    term !== typed || (searched ? issues.isFetching || found.isFetching : board.isPending);

  return {
    tickets: [...typedTicket(typed, tickets), ...tickets],
    pulls: withPulls ? [...typedPull(typed, pulls), ...pulls] : [],
    searching: working,
  };
};

/** This instance's projects, from the dashboard, when the picker offers them. */
const useProjects = (enabled: boolean) =>
  useDashboardPart((dashboard) => dashboard.projects, enabled).data ?? [];

// What's typed, when it's a link a to-do or event could keep, as their own lists check one.
const typedUrl = (query: string) => {
  const url = query.trim();

  return z.safeParse(WebUrlsSchema, [url]).success ? [url] : [];
};

type SearchOffer = {
  work: boolean;
  pulls: boolean;
  events: boolean;
  projects: boolean;
  web: boolean;
};

/**
 * What the link picker searches beyond its place's own lists: tickets, pull requests, events and
 * projects, and a web link when what's typed is one.
 */
export const useLinkSearch = (query: string, offer: SearchOffer) => {
  const work = useWorkSearch(query, offer.work, offer.pulls);
  const events = useEvents(offer.events);
  const projects = useProjects(offer.projects);

  return {
    tickets: offer.work ? work.tickets : [],
    pulls: offer.work ? work.pulls : [],
    events: events.events,
    projects: offer.projects ? projects : [],
    urls: offer.web ? typedUrl(query) : [],
    searching: (offer.work && work.searching) || events.searching,
  };
};

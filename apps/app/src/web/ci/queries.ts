import { queryOptions } from '@tanstack/react-query';
import type { Query } from '@tanstack/react-query';
import { apiPath } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { CI_READ_CACHE_MS } from '@visor/shared/ci/ci-timing';
import {
  ciJobsViewSchema,
  ciLogViewSchema,
  ciViewSchema,
  ticketExternalLinksSchema,
} from '@visor/shared/ci/view';
import type { CiIdentity, CiJobsView, CiRun, CiView } from '@visor/shared/ci/view';
import { request } from '@visor/ui/api';

export type CiTicketContext = Pick<
  Ticket,
  'key' | 'conversationId' | 'stage' | 'pullRequest' | 'linkedTicket'
> & {
  pull?: string;
};

const chosen = (ticket: CiTicketContext) =>
  ticket.pull && ticket.pull !== ticket.pullRequest?.url ? ticket.pull : undefined;

const ciPath = (ticket: CiTicketContext, path: string, refresh = false) => {
  const params = new URLSearchParams();
  const pull = chosen(ticket);

  if (pull) params.set('pull', pull);

  if (refresh) params.set('refresh', '1');

  const query = params.toString();

  return `${ticketPath(ticket.key)}${path}${query ? `?${query}` : ''}`;
};

const ticketKey = (ticket: CiTicketContext) =>
  [
    'ticket-ci',
    ticket.key,
    ticket.conversationId,
    ticket.stage,
    ticket.pullRequest?.url ?? null,
    chosen(ticket) ?? null,
    ticket.linkedTicket?.key ?? null,
  ] as const;

const identityKey = (identity: CiIdentity) =>
  [
    identity.scopeId,
    identity.attemptId,
    identity.repo,
    identity.pr,
    identity.head,
    identity.branch,
  ] as const;

// oxlint-disable-next-line visor/comments -- TanStack cache lifetime tied to server cache
// Kept for a while after the dialog closes, so opening it again shows the last read at once
// while a fresh one loads behind it. A read stays fresh as long as the server's cache keeps it.
const readOptions = {
  staleTime: CI_READ_CACHE_MS,
  gcTime: 5 * 60_000,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

const LIVE_MS = 20_000;

const unfinished = (items: { finished: boolean }[] | undefined) =>
  Boolean(items?.some((item) => !item.finished));

// A read that failed, like one after the PR closed, stops polling until the owner refreshes.
const live = <T>(query: Query<T>, going: boolean) =>
  query.state.status !== 'error' && going ? LIVE_MS : false;

export const ticketLinksOptions = (ticket: CiTicketContext) =>
  queryOptions({
    ...readOptions,
    queryKey: [...ticketKey(ticket), 'links'],
    queryFn: ({ signal }) =>
      request(apiPath('chatLinks', { key: ticket.key }), ticketExternalLinksSchema(ticket.key), {
        signal,
      }),
  });

export const ciViewOptions = (ticket: CiTicketContext, refresh = 0) =>
  queryOptions({
    ...readOptions,
    queryKey: [...ticketKey(ticket), 'view', 'unobserved-head', refresh],
    refetchInterval: (query: Query<CiView>) => live(query, unfinished(query.state.data?.runs)),
    queryFn: ({ signal }) =>
      request(ciPath(ticket, '/ci', refresh > 0), ciViewSchema(ticket.key), { signal }),
  });

export const ciJobsOptions = (
  ticket: CiTicketContext,
  identity: CiIdentity,
  run: CiRun,
  refresh = 0,
) =>
  queryOptions({
    ...readOptions,
    queryKey: [
      ...ticketKey(ticket),
      ...identityKey(identity),
      'run',
      run.id,
      run.attempt,
      'jobs',
      refresh,
    ],
    // A queued run has no jobs yet, so the run's own status keeps it polling too.
    refetchInterval: (query: Query<CiJobsView>) =>
      live(query, !run.finished || unfinished(query.state.data?.jobs)),
    queryFn: ({ signal }) =>
      request(
        ciPath(ticket, `/ci/runs/${run.id}/jobs`, refresh > 0),
        ciJobsViewSchema(identity, run.id, run.attempt),
        { signal },
      ),
  });

export const ciLogOptions = (
  ticket: CiTicketContext,
  identity: CiIdentity,
  runId: number,
  jobId: number,
  attempt: number,
  finished: boolean,
  refresh = 0,
) =>
  queryOptions({
    ...readOptions,
    queryKey: [
      ...ticketKey(ticket),
      ...identityKey(identity),
      'run',
      runId,
      'attempt',
      attempt,
      'job',
      jobId,
      'log',
      // A job that finishes has a log at last, where it had none while it ran.
      finished,
      refresh,
    ],
    queryFn: ({ signal }) =>
      request(
        ciPath(ticket, `/ci/runs/${runId}/jobs/${jobId}/log`, refresh > 0),
        ciLogViewSchema(identity, runId, jobId, attempt),
        { signal },
      ),
  });

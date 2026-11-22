import type { QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPulls } from '@visor/shared/github';
import { DEFAULT_JIRA_BOARD, type JiraBoard, type JiraIssue } from '@visor/shared/jira-panel';
import type { LinkedNow } from '@visor/shared/link';
import { type LinkedNeedsNow, NEEDS_EVENT } from '@visor/shared/needs-you-rows';
import type { Todo } from '@visor/shared/todo-list';

import { needsDependencies } from '@/server/needs/needs.fixture';
import { createNeeds } from '@/server/needs/service';
import { DASHBOARD_KEY, NEEDS_KEY } from '@/web/data/query-keys';
import { pullsOptions } from '@/web/github/queries';
import { boardIssuesOptions } from '@/web/jira/queries';
import { SETTINGS_KEY } from '@/web/settings/data';
import { browserTimeZone } from '@/web/shared/time-zone';

/** What a fixture's Needs you is made from; anything left out answers with nothing. */
export type NeedsSources = {
  dashboard: Dashboard;
  /** Pending, the answer waits on it a moment and then says it's still loading, as the server's does. */
  linked?: LinkedNeedsNow | Promise<LinkedNeedsNow>;
  pulls?: GithubPulls;
  issues?: JiraIssue[];
  board?: JiraBoard;
  /** The todos `/api/todos/lookup` finds, done ones included. */
  todos?: Pick<Todo, 'id'>[];
};

const readNeeds = (
  { dashboard, linked, pulls, issues, board, todos }: NeedsSources,
  timeZone: string | null,
) => {
  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => dashboard,
      ...(linked ? { linked: async () => linked } : {}),
      ...(pulls ? { pulls: async () => pulls } : {}),
      ...(issues ? { issues: async () => issues } : {}),
      ...(board ? { board: async () => board } : {}),
      ...(todos ? { todos: async () => todos } : {}),
    }),
  );

  return needs.read(timeZone ?? undefined);
};

type Sources = () => NeedsSources | Promise<NeedsSources>;

// How often the stream reads its sources again, as the server does after each commit.
const STREAM_TICK_MS = 100;

const encoder = new TextEncoder();

// happy-dom in a parallel test worker takes only its own realm's ReadableStream as a body, reading
// any other as text, so the stream is made from the class one of its own bodies has.
const bodyStream = (): typeof ReadableStream => {
  const made: unknown = new Response('-').body?.constructor;

  return typeof made === 'function' ? (made as typeof ReadableStream) : ReadableStream;
};

// Needs you's stream over `sources`: the answer at once, and again whenever it changes.
const streamNeeds = (sources: Sources, timeZone: string | null) => {
  let timer: ReturnType<typeof setInterval> | undefined;

  return new Response(
    new (bodyStream())<Uint8Array>({
      start(controller) {
        let sent = '';
        let reading = false;

        const send = async () => {
          if (reading) return;

          reading = true;

          try {
            const data = JSON.stringify(await readNeeds(await sources(), timeZone));

            if (data !== sent)
              controller.enqueue(encoder.encode(`event: ${NEEDS_EVENT}\ndata: ${data}\n\n`));

            sent = data;
          } catch (error) {
            clearInterval(timer);
            controller.error(error);
          } finally {
            reading = false;
          }
        };

        void send();
        timer = setInterval(send, STREAM_TICK_MS);
      },
      cancel() {
        clearInterval(timer);
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
};

/**
 * Answers `GET /api/needs` and its stream with the server's own rules over `sources`, read when
 * they're asked, and leaves any other request alone.
 */
export const answerNeeds = async (request: Request, sources: Sources) => {
  const url = new URL(request.url);
  const timeZone = url.searchParams.get('timeZone');

  if (request.method !== 'GET') return undefined;

  if (url.pathname === '/api/needs/events') return streamNeeds(sources, timeZone);

  if (url.pathname !== '/api/needs') return undefined;

  return Response.json(await readNeeds(await sources(), timeZone));
};

/**
 * Gives every Needs you read the server's answer over `sources` from the start, for a render that
 * can't wait for a request, like a static one.
 */
export const seedNeeds = async (client: QueryClient, sources: NeedsSources) =>
  client.setQueryDefaults(NEEDS_KEY, {
    initialData: await readNeeds(sources, browserTimeZone()),
    staleTime: Infinity,
  });

type SettingsData = { settings: { jiraBoard?: JiraBoard } };

/** Needs you's sources as a test's query cache holds them, the way the page would have read them. */
export const cachedNeedsSources = (client: QueryClient): NeedsSources => {
  const dashboard = client.getQueryData<Dashboard>(DASHBOARD_KEY);

  if (!dashboard) throw new Error('Needs you was asked for before the dashboard was there.');

  return {
    dashboard,
    linked: client.getQueryData<LinkedNow>(['instances', 'now']),
    pulls: client.getQueryData(pullsOptions.queryKey),
    issues: client.getQueryData(boardIssuesOptions().queryKey),
    board:
      client.getQueryData<SettingsData>(SETTINGS_KEY)?.settings.jiraBoard ?? DEFAULT_JIRA_BOARD,
  };
};

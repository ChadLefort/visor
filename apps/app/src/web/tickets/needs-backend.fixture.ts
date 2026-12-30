import type { QueryClient } from '@tanstack/react-query';
import type { GithubPulls } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { JiraBoard, JiraIssue } from '@visor/shared/jira/jira-panel';
import type { LinkedNow } from '@visor/shared/link/link';
import { NeedDismissalsRequestSchema } from '@visor/shared/needs-you/needs-you-dismissals';
import type {
  NeedDismissal,
  NeedDismissalsRequest,
} from '@visor/shared/needs-you/needs-you-dismissals';
import { NEEDS_EVENT } from '@visor/shared/needs-you/needs-you-rows';
import { localTimeZone } from '@visor/shared/time/time-zone';

import type { LinkedNeedsNow } from '~/server/needs/linked-needs';
import { needsDependencies } from '~/server/needs/needs.fixture';
import { createNeeds } from '~/server/needs/service';
import { DASHBOARD_KEY, NEEDS_KEY } from '~/web/data/query-keys';
import { pullsOptions } from '~/web/github/queries';
import { boardIssuesOptions } from '~/web/jira/queries';
import { SETTINGS_KEY } from '~/web/settings/data';

export type NeedsSources = {
  dashboard: Dashboard;
  linked?: LinkedNeedsNow | Promise<LinkedNeedsNow>;
  pulls?: GithubPulls;
  issues?: JiraIssue[];
  board?: JiraBoard;
};

const readNeeds = (
  { dashboard, linked, pulls, issues, board }: NeedsSources,
  timeZone: string | null,
) => {
  const needs = createNeeds(
    needsDependencies({
      dashboard: async () => dashboard,
      ...(linked ? { linked: async () => linked } : {}),
      ...(pulls ? { pulls: async () => pulls } : {}),
      ...(issues ? { issues: async () => issues } : {}),
      ...(board ? { board: async () => board } : {}),
    }),
  );

  return needs.read(timeZone ?? undefined);
};

type Sources = () => NeedsSources | Promise<NeedsSources>;

const STREAM_TICK_MS = 100;

const encoder = new TextEncoder();

// happy-dom in a parallel test worker takes only its own realm's ReadableStream as a body, reading
// any other as text, so the stream is made from the class one of its own bodies has.
const bodyStream = (): typeof ReadableStream => {
  const made: unknown = new Response('-').body?.constructor;

  return typeof made === 'function' ? (made as typeof ReadableStream) : ReadableStream;
};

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

            if (data !== sent) {
              controller.enqueue(encoder.encode(`event: ${NEEDS_EVENT}\ndata: ${data}\n\n`));
            }

            sent = data;
          } catch (error) {
            clearInterval(timer);
            controller.error(error);
          } finally {
            reading = false;
          }
        };

        void send();
        timer = setInterval(() => {
          void send();
        }, STREAM_TICK_MS);
      },
      cancel() {
        clearInterval(timer);
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
};

export const answerNeeds = async (request: Request, sources: Sources) => {
  const url = new URL(request.url);
  const timeZone = url.searchParams.get('timeZone');

  if (request.method !== 'GET') return undefined;

  if (url.pathname === '/api/needs/events') return streamNeeds(sources, timeZone);

  if (url.pathname !== '/api/needs') return undefined;

  return Response.json(await readNeeds(await sources(), timeZone));
};

export const dismissalsBackend = (
  refuse?: (change: NeedDismissalsRequest) => Response | undefined,
) => {
  let dismissals: NeedDismissal[] = [];

  const handle = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (request.method !== 'POST' || pathname !== '/api/needs/dismissals') return undefined;

    const change = NeedDismissalsRequestSchema.parse(await request.json());
    const refused = refuse?.(change);

    if (refused) return refused;

    const { add = [], remove = [] } = change;
    const at = new Date().toISOString();
    const changed = new Set([...remove, ...add.map((item) => item.key)]);

    dismissals = [
      ...add.map((item) => ({ ...item, at })),
      ...dismissals.filter((item) => !changed.has(item.key)),
    ];

    return Response.json(dismissals);
  };

  return { handle, dismissals: () => dismissals };
};

export const seedNeeds = async (client: QueryClient, sources: NeedsSources) =>
  client.setQueryDefaults(NEEDS_KEY, {
    initialData: await readNeeds(sources, localTimeZone()),
    staleTime: Infinity,
  });

type SettingsData = { settings: { jiraBoard?: JiraBoard } };

export const cachedNeedsSources = (client: QueryClient): NeedsSources => {
  const dashboard = client.getQueryData<Dashboard>(DASHBOARD_KEY);

  if (!dashboard) throw new Error('Needs you was asked for before the dashboard was there.');

  return {
    dashboard,
    linked: client
      .getQueryData<LinkedNow>(['instances', 'now'])
      ?.map((entry) => ({ ...entry, complete: true })),
    pulls: client.getQueryData(pullsOptions.queryKey),
    issues: client.getQueryData(boardIssuesOptions().queryKey),
    board:
      client.getQueryData<SettingsData>(SETTINGS_KEY)?.settings.jiraBoard ?? DEFAULT_JIRA_BOARD,
  };
};

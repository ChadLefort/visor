/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import type { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import type { NeedDismissalsRequest } from '@visor/shared/needs-you-dismissals';
import type { LinkedNeedsNow } from '@visor/shared/needs-you-rows';
import { testQueryClient } from '@visor/testing/render.fixture';

import { DASHBOARD_KEY, NEEDS_KEY } from '@/web/data/query-keys';
import { updateDashboard } from '@/web/data/update-dashboard';
import { invalidatePull } from '@/web/github/queries';
import { rereadIssue } from '@/web/jira/issue-changes';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { SETTINGS_KEY } from '@/web/settings/data';
import { deliverySettingsFixture } from '@/web/settings/fixtures.test-utils';
import {
  sidebarHandoffIssues,
  sidebarHandoffPulls,
  sidebarLinkedItems,
  sidebarLinkedNow,
  sidebarRouteDashboard,
} from '@/web/shell/sidebar-routes-data.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { isRemote } from './attention';
import { answerNeeds } from './needs-backend.fixture';
import { type Need, useNeeds } from './needs-you';

// The conversations among the rows, here or on a linked instance.
const keysOf = (all: Need[], remote: boolean) =>
  all.flatMap((need) =>
    need.kind === 'item' && isRemote(need.item) === remote ? [need.item.key] : [],
  );

const Probe = () => {
  const needs = useNeeds();
  const [first] = needs.handoffs;

  return (
    <>
      <button type="button" onClick={() => first && needs.dismiss(first, 'dismiss')}>
        Dismiss the first handoff
      </button>
      <output>
        {JSON.stringify({
          all: needs.all.map(({ id }) => id),
          waiting: keysOf(needs.all, false),
          remote: keysOf(needs.all, true),
          handoffs: needs.handoffs.map(({ id }) => id),
          attention: [...needs.attentionKeys],
          dismissed: needs.dismissed.map(({ key }) => key),
          places: needs.handoffs.flatMap(({ id, instance }) =>
            instance ? [`${id} on ${instance.name}`] : [],
          ),
          loading: needs.loading,
        })}
      </output>
    </>
  );
};

type Shown = {
  all: string[];
  waiting: string[];
  remote: string[];
  handoffs: string[];
  attention: string[];
  dismissed: string[];
  places: string[];
  loading: boolean;
};

const shown = (): Shown => JSON.parse(screen.getByRole('status').textContent ?? '{}');

const running = { ...generalTicket, key: 'local-running', summary: 'Running', status: 'running' };

const dashboard: Dashboard = {
  ...sidebarRouteDashboard,
  tickets: [...sidebarRouteDashboard.tickets, { ...running, status: 'running' as const }],
};

const jiraHandoff = 'jira:PROJ-11:ready-to-merge';

type Backend = {
  /** Never answers again. */
  hold: boolean;
  /** Answers with a server error. */
  fail: boolean;
  /** What the linked instances have on now, and the Needs you rows they share; pending, the server says it's still loading. */
  linked: LinkedNeedsNow | Promise<LinkedNeedsNow>;
  /** Holds every answer, and the stream's, until this settles. */
  gate?: Promise<void>;
  /** Holds each read's answer, made from the dashboard when it was asked, until this settles. */
  slowRead?: Promise<void>;
};

// Answers Needs you and its stream from whatever the dashboard holds as they read it, as `state`
// says, and keeps the dismissals a write sends. `reads` are the page's own GET requests.
// `dashboard: null` leaves the page without its dashboard until the test gives it one.
const renderNeeds = async ({
  dashboard: page = dashboard,
  ...start
}: Partial<Backend> & { dashboard?: Dashboard | null } = {}) => {
  const reads: URL[] = [];
  const answered: Promise<unknown>[] = [];

  const state: Backend = {
    hold: false,
    fail: false,
    linked: sidebarLinkedNow,
    ...start,
  };

  const queryClient = testQueryClient();

  queryClient.setQueryData(['instances', 'now'], sidebarLinkedItems);
  queryClient.setQueryData(SETTINGS_KEY, deliverySettingsFixture);

  const sources = async () => {
    if (state.hold) await new Promise(() => {});

    if (state.fail) throw new Error('The server fell over.');

    await state.gate;

    return {
      dashboard: queryClient.getQueryData<Dashboard>(DASHBOARD_KEY) ?? dashboard,
      linked: state.linked,
      pulls: sidebarHandoffPulls,
      issues: sidebarHandoffIssues.map((issue) => ({ ...issue, mine: true })),
      board: deliverySettingsFixture.settings.jiraBoard,
    };
  };

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/needs/dismissals') {
      const { add = [] } = (await request.json()) as NeedDismissalsRequest;

      return Response.json(add.map((item) => ({ ...item, at: new Date().toISOString() })));
    }

    if (url.pathname === '/api/needs') reads.push(url);

    if (state.fail && url.pathname.startsWith('/api/needs'))
      return Response.json({ error: 'The server fell over.' }, { status: 500 });

    if (url.pathname !== '/api/needs') return answerNeeds(request, sources);

    const answer = answerNeeds(request, sources).then(async (response) => {
      await state.slowRead;

      return response;
    });

    answered.push(answer);

    return answer;
  };

  const view = await renderWebComponent(<Probe />, {
    dashboard: page,
    queryClient,
    timeZone: 'America/New_York',
    handleRequest,
  });

  if (page && !state.gate && !state.slowRead && !(state.linked instanceof Promise))
    await waitFor(() => expect(shown().loading).toBe(false));

  // Once every read so far has its answer, late ones included.
  const served = () => Promise.all(answered);

  return { ...view, reads, state, served };
};

const snooze = (queryClient: QueryClient, key: string, snoozedUntil?: string) =>
  act(() => {
    updateDashboard(queryClient, (current) => ({
      ...current,
      tickets: current.tickets.map((ticket) =>
        ticket.key === key ? { ...ticket, snoozedUntil } : ticket,
      ),
    }));
  });

const LATER = '2099-01-01T00:00:00.000Z';

const deferred = () => {
  let open = () => {};

  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { promise, open };
};

it("lists the server's rows as the lists read them, asked in this browser's time zone", async () => {
  const { reads } = await renderNeeds();
  const rows = shown();

  expect(reads[0]?.searchParams.get('timeZone')).toBe('America/New_York');
  expect(rows.waiting).toEqual(expect.arrayContaining(['local-approval', 'chat-project']));
  expect(rows.waiting).not.toContain('chat-snoozed');
  expect(rows.waiting).not.toContain('local-running');
  expect(rows.remote).toEqual(['remote-approval']);
  expect(rows.handoffs).toContain(jiraHandoff);
  // The agents' rows here, then the linked instance's, then the handoffs.
  expect(rows.all).toEqual([
    ...rows.attention,
    'https://fixture.invalid:remote-approval',
    ...rows.handoffs,
  ]);
});

it('takes a snoozed, archived or dismissed row away before the server answers again', async () => {
  const { queryClient, state, user } = await renderNeeds();
  const [handoff] = shown().handoffs;

  state.hold = true;
  act(() => {
    updateDashboard(queryClient, (current) => ({
      ...current,
      tickets: current.tickets.map((ticket) => {
        if (ticket.key === 'local-approval') return { ...ticket, snoozedUntil: LATER };

        return ticket.key === 'local-blocked'
          ? { ...ticket, archivedAt: '2026-01-02T00:00:00.000Z' }
          : ticket;
      }),
    }));
  });

  // The server's answer to the change never comes, so only the cached dashboard can take them away.
  await waitFor(() => expect(shown().waiting).not.toContain('local-approval'));
  expect(shown().waiting).not.toContain('local-blocked');

  await user.click(screen.getByRole('button', { name: 'Dismiss the first handoff' }));

  await waitFor(() => expect(shown().handoffs).not.toContain(handoff));
  expect(shown().dismissed).toHaveLength(1);
});

it('brings an unsnoozed conversation back at once, without asking again', async () => {
  const { queryClient, reads } = await renderNeeds();
  const asked = reads.length;

  snooze(queryClient, 'local-approval', LATER);
  await waitFor(() => expect(shown().waiting).not.toContain('local-approval'));

  snooze(queryClient, 'local-approval');

  await waitFor(() => expect(shown().waiting).toContain('local-approval'));
  expect(shown().attention).toContain('local-approval');
  expect(reads).toHaveLength(asked);
});

it("a read that left before a change doesn't undo what the stream sent after it", async () => {
  const slow = deferred();
  const { queryClient, reads, served } = await renderNeeds({ slowRead: slow.promise });

  await waitFor(() => expect(reads).toHaveLength(1));
  // Only the server's rows can add one, so only a late answer from before could take it away.
  act(() => {
    updateDashboard(queryClient, (current) => ({
      ...current,
      tickets: [...current.tickets, { ...running, key: 'local-new', status: 'approval' as const }],
    }));
  });
  await waitFor(() => expect(shown().waiting).toContain('local-new'));
  await act(async () => {
    slow.open();
    await served();
  });
  await waitFor(() => expect(queryClient.isFetching({ queryKey: NEEDS_KEY })).toBe(0));

  expect(shown().waiting).toContain('local-new');
});

it("keeps the last answer when Needs you can't be read, and isn't loading once it was", async () => {
  const { queryClient, state } = await renderNeeds();
  const before = shown();

  state.fail = true;
  snooze(queryClient, 'local-waiting', LATER);

  await waitFor(() => expect(shown().waiting).not.toContain('local-waiting'));

  const after = shown();

  expect(after.handoffs).toEqual(before.handoffs);
  expect(after.remote).toEqual(['remote-approval']);
  expect(after.loading).toBe(false);
});

it("lists nothing until this page's dashboard is here, then every row at once", async () => {
  const { queryClient } = await renderNeeds({ dashboard: null });

  // The linked instance and the handoffs could show on the server's word alone; they wait.
  await waitFor(() =>
    expect(queryClient.getQueriesData({ queryKey: NEEDS_KEY })[0]?.[1]).toBeTruthy(),
  );
  expect(shown()).toMatchObject({ all: [], loading: true });

  act(() => {
    queryClient.setQueryData(DASHBOARD_KEY, dashboard);
  });

  await waitFor(() => expect(shown().loading).toBe(false));
  expect(shown().all).toEqual(
    expect.arrayContaining([
      'local-approval',
      'https://fixture.invalid:remote-approval',
      jiraHandoff,
    ]),
  );
});

it('settles with no rows when the first read fails', async () => {
  await renderNeeds({ fail: true });

  // With no rows to show them in, the chats that need the owner stay in the other lists.
  expect(shown()).toMatchObject({ all: [], attention: [], loading: false });
});

it('holds no chat back from the other lists until Needs you has answered', async () => {
  const gate = deferred();
  const { reads } = await renderNeeds({ gate: gate.promise });

  await waitFor(() => expect(reads).toHaveLength(1));
  expect(shown().attention).toEqual([]);
  act(gate.open);

  await waitFor(() => expect(shown().attention).toContain('local-approval'));
  expect(shown().waiting).toContain('local-approval');
});

it('follows the server from still loading to every row, without asking again', async () => {
  const linked = Promise.withResolvers<LinkedNeedsNow>();
  const { reads, state } = await renderNeeds({ linked: linked.promise });

  await waitFor(() => expect(shown().loading).toBe(true), { timeout: 5_000 });

  state.linked = sidebarLinkedNow;
  linked.resolve(sidebarLinkedNow);

  await waitFor(() => expect(shown().loading).toBe(false), { timeout: 5_000 });
  expect(shown().handoffs).toContain(jiraHandoff);
  expect(reads).toHaveLength(1);
});

it("follows a linked instance's waiting rows", async () => {
  const { queryClient, state } = await renderNeeds();
  const [linked] = sidebarLinkedNow;

  if (!linked) throw new Error('The fixture has a linked instance.');

  const next = [
    {
      ...linked,
      items: [
        { ...linked.items[0], status: 'running' },
        { ...linked.items[0], key: 'remote-question', status: 'waiting', question: 'Ship it?' },
      ],
    },
  ];

  state.linked = next as LinkedNeedsNow;
  act(() => {
    queryClient.setQueryData(['instances', 'now'], next);
  });

  await waitFor(() => expect(shown().remote).toEqual(['remote-question']));
  expect(shown().all).toContain('https://fixture.invalid:remote-question');
  expect(shown().all).not.toContain('https://fixture.invalid:remote-approval');
});

it("lists a linked instance's own rows with where they live, a todo there included", async () => {
  const studio = { url: 'https://studio.example.test', name: 'Studio' };

  const due = {
    id: 'todo:todo-studio:2026-11-11T11:00:00.000Z',
    kind: 'todo' as const,
    state: 'due' as const,
    label: 'Due',
    title: 'Renew the passport',
    action: 'Due',
    reason: 'Today',
    target: { kind: 'todo' as const, id: 'todo-studio' },
    pulls: [],
  };

  const review = {
    ...due,
    id: 'review:example/studio#4:review',
    kind: 'review' as const,
    state: 'review' as const,
    label: 'studio#4',
    action: 'Review PR',
    target: { kind: 'pull' as const, repository: 'example/studio', number: 4 },
    pulls: ['example/studio#4'],
  };

  await renderNeeds({
    linked: [...sidebarLinkedNow, { instance: studio, items: [], needs: [due, review] }],
  });

  expect(shown().places).toEqual([`${due.id} on Studio`, `${review.id} on Studio`]);
});

it('asks again after a pull request or Jira issue changes in Visor', async () => {
  const { queryClient, reads } = await renderNeeds();
  const asked = reads.length;

  await act(() => invalidatePull(queryClient, 'example/storefront', 11));
  await waitFor(() => expect(reads.length).toBe(asked + 1));

  await act(() => rereadIssue(queryClient, 'PROJ-11'));
  await waitFor(() => expect(reads.length).toBe(asked + 2));
});

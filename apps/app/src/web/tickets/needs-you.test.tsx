/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import type { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import type { NeedDismissalsRequest } from '@visor/shared/needs-you-dismissals';
import type { LinkedNeedsNow } from '@visor/shared/needs-you-rows';
import { testQueryClient } from '@visor/testing/render.fixture';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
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
  /** Never answers. */
  hold: boolean;
  /** Answers with a server error. */
  fail: boolean;
  /** Answers as the server does while it waits on a source. */
  loading: boolean;
  /** What the linked instances have on now, and the Needs you rows they share. */
  linked: LinkedNeedsNow;
  /** Holds each answer, made from what the dashboard held when it was asked, until this settles. */
  gate?: Promise<void>;
};

// Answers Needs you from whatever the dashboard holds when it's asked, as `state` says, and keeps
// the dismissals a write sends.
const renderNeeds = async (start: Partial<Backend> = {}) => {
  const requests: URL[] = [];

  const state: Backend = {
    hold: false,
    fail: false,
    loading: false,
    linked: sidebarLinkedNow,
    ...start,
  };

  const queryClient = testQueryClient();

  queryClient.setQueryData(['instances', 'now'], sidebarLinkedItems);
  queryClient.setQueryData(SETTINGS_KEY, deliverySettingsFixture);

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/needs/dismissals') {
      const { add = [] } = (await request.json()) as NeedDismissalsRequest;

      return Response.json(add.map((item) => ({ ...item, at: new Date().toISOString() })));
    }

    if (url.pathname !== '/api/needs') return undefined;

    requests.push(url);

    if (state.hold) return new Promise<Response>(() => {});

    if (state.fail) return Response.json({ error: 'The server fell over.' }, { status: 500 });

    const answer = await answerNeeds(request, () => ({
      dashboard: queryClient.getQueryData<Dashboard>(DASHBOARD_KEY) ?? dashboard,
      linked: state.linked,
      pulls: sidebarHandoffPulls,
      issues: sidebarHandoffIssues.map((issue) => ({ ...issue, mine: true })),
      board: deliverySettingsFixture.settings.jiraBoard,
    }));

    await state.gate;

    return state.loading && answer
      ? Response.json({ ...(await answer.json()), loading: true })
      : answer;
  };

  const view = await renderWebComponent(<Probe />, {
    dashboard,
    queryClient,
    timeZone: 'America/New_York',
    handleRequest,
  });

  if (!state.loading && !state.gate) await waitFor(() => expect(shown().loading).toBe(false));

  return { ...view, requests, state };
};

const snooze = (queryClient: QueryClient, key: string) =>
  act(() => {
    updateDashboard(queryClient, (current) => ({
      ...current,
      tickets: current.tickets.map((ticket) =>
        ticket.key === key ? { ...ticket, snoozedUntil: '2099-01-01T00:00:00.000Z' } : ticket,
      ),
    }));
  });

it("lists the server's rows as the lists read them, asked in this browser's time zone", async () => {
  const { requests } = await renderNeeds();
  const rows = shown();

  expect(requests[0]?.searchParams.get('timeZone')).toBe('America/New_York');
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
        if (ticket.key === 'local-approval')
          return { ...ticket, snoozedUntil: '2099-01-01T00:00:00.000Z' };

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

it('brings an unsnoozed conversation back once the server answers again', async () => {
  const { queryClient, requests } = await renderNeeds();
  const asked = requests.length;

  const snooze = (snoozedUntil?: string) =>
    act(() => {
      updateDashboard(queryClient, (current) => ({
        ...current,
        tickets: current.tickets.map((ticket) =>
          ticket.key === 'local-approval' ? { ...ticket, snoozedUntil } : ticket,
        ),
      }));
    });

  snooze('2099-01-01T00:00:00.000Z');
  await waitFor(() => expect(requests.length).toBe(asked + 1));
  await waitFor(() => expect(shown().waiting).not.toContain('local-approval'));

  snooze(undefined);

  await waitFor(() => expect(requests.length).toBe(asked + 2));
  await waitFor(() => expect(shown().waiting).toContain('local-approval'));
  expect(shown().attention).toContain('local-approval');
});

it('asks again when a conversation stops waiting on the owner', async () => {
  const { queryClient, requests } = await renderNeeds();
  const asked = requests.length;

  snooze(queryClient, 'local-waiting');

  await waitFor(() => expect(requests.length).toBe(asked + 1));
  await waitFor(() => expect(shown().waiting).not.toContain('local-waiting'));
});

it('asks again when the dashboard moves while the first read is on its way', async () => {
  let open = () => {};

  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });

  const { queryClient, requests } = await renderNeeds({ gate });

  await waitFor(() => expect(requests).toHaveLength(1));
  snooze(queryClient, 'local-waiting');
  await waitFor(() => expect(shown().attention).not.toContain('local-waiting'));
  act(open);

  await waitFor(() => expect(requests).toHaveLength(2));
  await waitFor(() => expect(shown().loading).toBe(false));
  expect(shown().waiting).not.toContain('local-waiting');
});

it("keeps the last answer when a read fails, and isn't loading once one has", async () => {
  const { queryClient, requests, state } = await renderNeeds();
  const before = shown();
  const asked = requests.length;

  state.fail = true;
  snooze(queryClient, 'local-waiting');

  await waitFor(() => expect(requests.length).toBe(asked + 1));
  await waitFor(() => expect(shown().waiting).not.toContain('local-waiting'));

  const after = shown();

  expect(after.handoffs).toEqual(before.handoffs);
  expect(after.remote).toEqual(['remote-approval']);
  expect(after.loading).toBe(false);
});

it('settles with no rows when the first read fails', async () => {
  await renderNeeds({ fail: true });

  // With no rows to show them in, the chats that need the owner stay in the other lists.
  expect(shown()).toMatchObject({ all: [], attention: [], loading: false });
});

it('holds no chat back from the other lists until Needs you has answered', async () => {
  let open = () => {};

  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });

  const { requests } = await renderNeeds({ gate });

  await waitFor(() => expect(requests).toHaveLength(1));
  expect(shown().attention).toEqual([]);
  act(open);

  await waitFor(() => expect(shown().attention).toContain('local-approval'));
  expect(shown().waiting).toContain('local-approval');
});

it('asks again soon while the server says a source is still loading', async () => {
  const { requests, state } = await renderNeeds({ loading: true });

  await waitFor(() => expect(requests.length).toBeGreaterThan(0));
  expect(shown().loading).toBe(true);

  state.loading = false;

  // Well before the half-minute refresh.
  await waitFor(() => expect(shown().loading).toBe(false), { timeout: 5_000 });
  expect(requests.length).toBe(2);
  expect(shown().handoffs).toContain(jiraHandoff);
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
  const { queryClient, requests } = await renderNeeds();
  const asked = requests.length;

  await act(() => invalidatePull(queryClient, 'example/storefront', 11));
  await waitFor(() => expect(requests.length).toBe(asked + 1));

  await act(() => rereadIssue(queryClient, 'PROJ-11'));
  await waitFor(() => expect(requests.length).toBe(asked + 2));
});

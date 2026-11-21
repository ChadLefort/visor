/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import type { NeedDismissalsRequest } from '@visor/shared/needs-you-dismissals';
import { testQueryClient } from '@visor/testing/render.fixture';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { updateDashboard } from '@/web/data/update-dashboard';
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

import { answerNeeds } from './needs-backend.fixture';
import { useNeeds } from './needs-you';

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
          waiting: needs.priority.waiting.map(({ key }) => key),
          remote: needs.remote.waiting.map(({ key }) => key),
          handoffs: needs.handoffs.map(({ id }) => id),
          attention: [...needs.attentionKeys],
          dismissed: needs.dismissed.map(({ key }) => key),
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
  loading: boolean;
};

const shown = (): Shown => JSON.parse(screen.getByRole('status').textContent ?? '{}');

const running = { ...generalTicket, key: 'local-running', summary: 'Running', status: 'running' };

const dashboard: Dashboard = {
  ...sidebarRouteDashboard,
  tickets: [...sidebarRouteDashboard.tickets, { ...running, status: 'running' as const }],
};

const jiraHandoff = 'jira:PROJ-11:ready-to-merge';

// Answers Needs you from whatever the dashboard holds when it's asked, held while `hold` says so,
// and keeps the dismissals a write sends.
const renderNeeds = async () => {
  const requests: URL[] = [];
  const state = { hold: false };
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

    return answerNeeds(request, () => ({
      dashboard: queryClient.getQueryData<Dashboard>(DASHBOARD_KEY) ?? dashboard,
      linked: sidebarLinkedNow,
      pulls: sidebarHandoffPulls,
      issues: sidebarHandoffIssues.map((issue) => ({ ...issue, mine: true })),
      board: deliverySettingsFixture.settings.jiraBoard,
    }));
  };

  const view = await renderWebComponent(<Probe />, {
    dashboard,
    queryClient,
    timeZone: 'America/New_York',
    handleRequest,
  });

  await waitFor(() => expect(shown().loading).toBe(false));

  return { ...view, requests, state };
};

it("lists the server's rows as the lists read them, asked in this browser's time zone", async () => {
  const { requests } = await renderNeeds();
  const rows = shown();

  expect(requests[0]?.searchParams.get('timeZone')).toBe('America/New_York');
  expect(rows.waiting).toEqual(expect.arrayContaining(['local-approval', 'chat-project']));
  expect(rows.waiting).not.toContain('chat-snoozed');
  expect(rows.waiting).not.toContain('local-running');
  expect(rows.attention).toEqual(rows.waiting);
  expect(rows.remote).toEqual(['remote-approval']);
  expect(rows.handoffs).toContain(jiraHandoff);
  // The agents' rows here, then the linked instance's, then the handoffs.
  expect(rows.all).toEqual([
    ...rows.waiting,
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

it('brings an unsnoozed conversation back before the server answers again', async () => {
  const { queryClient, requests, state } = await renderNeeds();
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

  state.hold = true;
  snooze(undefined);

  await waitFor(() => expect(shown().waiting).toContain('local-approval'));
  expect(shown().attention).toContain('local-approval');
});

it('asks again when a waiting row changes, not for each token a running reply streams', async () => {
  const { queryClient, requests } = await renderNeeds();
  const asked = requests.length;

  act(() => {
    updateDashboard(queryClient, (current) => ({
      ...current,
      // A token moves a conversation's time, whether it's working or waits on the owner too.
      tickets: current.tickets.map((ticket) =>
        ticket.key === running.key || ticket.key === 'local-approval'
          ? { ...ticket, updatedAt: new Date().toISOString() }
          : ticket,
      ),
    }));
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  expect(requests).toHaveLength(asked);

  act(() => {
    updateDashboard(queryClient, (current) => ({
      ...current,
      tickets: current.tickets.map((ticket) =>
        ticket.key === 'local-waiting'
          ? { ...ticket, snoozedUntil: '2099-01-01T00:00:00.000Z' }
          : ticket,
      ),
    }));
  });

  await waitFor(() => expect(requests.length).toBe(asked + 1));
  await waitFor(() => expect(shown().waiting).not.toContain('local-waiting'));
});

/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { ConversationSnapshot, ModelCatalog } from '@visor/shared/conversation';
import type { AgentSettings } from '@visor/shared/types';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { DASHBOARD_KEY, modelCatalogKey, snapshotKey } from '~/web/data/query-keys';
import { dashboard } from '~/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { RunStatusline } from './RunStatusline';

const base = activitySnapshot('waiting', '2026-11-09T08:00:00.000Z');
const KEY = base.ticket.key;

const initial: ConversationSnapshot = {
  ...base,
  agent: {
    ...base.agent,
    model: { ...base.agent.model, name: 'GLaDOS', thinkingLevels: ['off', 'high'] },
  },
};

const catalog: ModelCatalog = {
  models: [initial.agent.model],
  runnable: ['fixture/fixture'],
  availability: 'available',
  workspace: { path: null, branch: null },
};

// The conversation's settings, with each change held until the test answers it, and read back as
// the live snapshot does.
const heldSettings = () => {
  const state = { snapshot: initial };
  const held: ((outcome: 'ok' | 'fail') => void)[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === `/api/tickets/${KEY}/snapshot`) return Response.json(state.snapshot);

    if (pathname !== `/api/tickets/${KEY}/settings`) return undefined;

    const { thinkingLevel } = (await request.json()) as AgentSettings;

    if ((await new Promise<'ok' | 'fail'>((settle) => held.push(settle))) === 'fail')
      return Response.json({ error: 'This model is busy elsewhere.' }, { status: 409 });

    state.snapshot = { ...state.snapshot, agent: { ...state.snapshot.agent, thinkingLevel } };

    // Only the new choice, as the endpoint answers.
    const { model, fast } = state.snapshot.agent;

    return Response.json({ model, thinkingLevel, fast });
  };

  const answer = async (outcome: 'ok' | 'fail') => {
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => held.shift()?.(outcome));
  };

  return { state, handleRequest, answer };
};

// The status line over the snapshot in the cache, as the conversation shows it.
const LiveStatusline = () => {
  const snapshot = useQuery<ConversationSnapshot>({
    queryKey: snapshotKey(KEY),
    enabled: false,
  }).data;

  return snapshot ? <RunStatusline ticket={snapshot.ticket} agent={snapshot.agent} /> : null;
};

const renderStatusline = () => {
  const backend = heldSettings();
  const queryClient = testQueryClient();

  queryClient.setQueryData(DASHBOARD_KEY, dashboard);
  queryClient.setQueryData(modelCatalogKey(KEY), catalog);
  queryClient.setQueryData(snapshotKey(KEY), initial);

  const view = renderComponent(<LiveStatusline />, {
    wrapper: PreferencesProvider,
    queryClient,
    handleRequest: backend.handleRequest,
  });

  const thinking = () =>
    screen.getByRole('button', { name: 'Thinking level (applies to next request)' });

  const pick = async (level: string) => {
    act(() => thinking().focus());
    await view.user.keyboard('{Enter}');

    const menu = await screen.findByRole('menu');

    await view.user.click(menu.querySelector<HTMLElement>(`[data-key="${level}"]`) ?? menu);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  };

  return { ...view, backend, queryClient, thinking, pick };
};

it('shows a thinking level the moment it is picked, and keeps it through a live update', async () => {
  const { backend, queryClient, thinking, pick } = renderStatusline();

  await pick('high');

  expect(thinking().textContent).toContain('high');

  // The live connection reports the conversation before the change lands; the pick stays.
  act(() => queryClient.setQueryData(snapshotKey(KEY), { ...initial, partial: 'Working' }));
  expect(thinking().textContent).toContain('high');

  await backend.answer('ok');
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(thinking().textContent).toContain('high');
  expect(backend.state.snapshot.agent.thinkingLevel).toBe('high');
});

it('puts back a refused thinking level and says why in a toast', async () => {
  const { backend, thinking, pick } = renderStatusline();

  await pick('high');
  expect(thinking().textContent).toContain('high');

  await backend.answer('fail');

  await waitFor(() => expect(thinking().textContent).toContain('off'));
  expect(Object.values(toastViews.getState())).toEqual([
    expect.objectContaining({
      kind: 'error',
      title: "Couldn't set thinking to high",
      detail: 'This model is busy elsewhere.',
      action: expect.objectContaining({ label: 'Try again' }),
    }),
  ]);
});

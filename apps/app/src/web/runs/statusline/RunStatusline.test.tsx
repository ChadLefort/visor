/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { QueryClient, useQuery } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import type { ConversationSnapshot, ModelCatalog } from '@visor/shared/chats/conversation';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { DASHBOARD_KEY, modelCatalogKey, snapshotKey } from '~/web/data/query-keys';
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

const heldSettings = () => {
  const state = { snapshot: initial };
  const held: ((outcome: 'ok' | 'fail') => void)[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === `/api/tickets/${KEY}/snapshot`) return Response.json(state.snapshot);

    if (pathname !== `/api/tickets/${KEY}/settings`) return undefined;

    const { thinkingLevel } = (await request.json()) as AgentSettings;

    if (
      (await new Promise<'ok' | 'fail'>((settle) => {
        held.push(settle);
      })) === 'fail'
    ) {
      return Response.json({ error: 'This model is busy elsewhere.' }, { status: 409 });
    }

    state.snapshot = { ...state.snapshot, agent: { ...state.snapshot.agent, thinkingLevel } };

    const { model, fast } = state.snapshot.agent;

    return Response.json({ model, thinkingLevel, fast });
  };

  const answer = async (outcome: 'ok' | 'fail') => {
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => held.shift()?.(outcome));
  };

  return { state, handleRequest, answer };
};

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
    screen.getByRole('button', { name: /^Thinking level \(applies to next request\)/ });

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
  act(() => {
    queryClient.setQueryData(snapshotKey(KEY), { ...initial, partial: 'Working' });
  });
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

type Marks = NonNullable<typeof dashboard.modelAvailability>['marks'];

const fixtureCatalog: ModelCatalog = { ...catalog, models: [base.agent.model] };

const modelChip = (marks: Marks, models = fixtureCatalog) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  queryClient.setQueryData(DASHBOARD_KEY, {
    ...dashboard,
    modelAvailability: { marks, fallbacks: [] },
  });
  queryClient.setQueryData(modelCatalogKey(KEY), models);

  const view = renderComponent(<RunStatusline ticket={base.ticket} agent={base.agent} />, {
    wrapper: PreferencesProvider,
    queryClient,
  });

  const chip = screen.getByRole('button', { name: /^Model \(applies to next request\)/ });
  const name = chip.getAttribute('aria-label');
  const banner = screen.queryByRole('note');

  view.unmount();

  return { name, banner };
};

const refused = {
  provider: 'fixture',
  modelId: 'fixture',
  kind: 'refused' as const,
  reason: 'OpenAI refused it (subscription)',
  since: '2026-11-09T08:00:00.000Z',
};

it("the model chip says when the chat's model was refused, and why, with no banner", () => {
  expect(modelChip([refused])).toEqual({
    name: 'Model (applies to next request): Fixture, unavailable: OpenAI refused it (subscription)',
    banner: null,
  });
});

it("a model that's left the catalog is unavailable, one the picker only filters out isn't, and one that runs says nothing", () => {
  const available = 'Model (applies to next request): Fixture';

  expect(modelChip([], { ...fixtureCatalog, models: [], runnable: [] }).name).toBe(
    "Model (applies to next request): Fixture, unavailable: fixture isn't signed in here, or no longer offers it",
  );
  expect(modelChip([], { ...fixtureCatalog, models: [] }).name).toBe(available);
  expect(modelChip([]).name).toBe(available);
});

it('only a refusal counts from the marks; a stale missing mark never beats the catalog', () => {
  const missing = {
    ...refused,
    kind: 'missing' as const,
    reason: "fixture isn't signed in here, or no longer offers it",
  };

  expect(modelChip([missing]).name).toBe('Model (applies to next request): Fixture');
});

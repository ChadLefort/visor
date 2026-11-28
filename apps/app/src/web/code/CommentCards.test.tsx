/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import type { AgentComment, Ticket } from '@visor/shared/types';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { dashboard } from '~/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { WithRouter } from '~/web/router/test-router.fixture';

import { useFolderComments } from './comment-threads';
import { AgentCommentCard } from './CommentCards';

const FOLDER = '/work/aperture';

const comment: AgentComment = {
  id: 'c-1',
  path: 'src/turret.ts',
  line: 4,
  endLine: 4,
  text: 'This turret never says goodbye.',
  at: '2026-11-13T08:00:00.000Z',
};

const ticket = { key: 'PROJ-1', summary: 'Test chamber', workspace: FOLDER } as Ticket;

const withComments = (extra: Partial<Ticket> = {}): Dashboard => ({
  ...dashboard,
  tickets: [{ ...ticket, agentComments: [comment], ...extra }],
});

// The comment changes, each held until the test answers it; the dashboard reads what's saved.
const heldComments = () => {
  const state = { dashboard: withComments() };
  const held: ((outcome: 'ok' | 'fail') => void)[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/dashboard') return Response.json(state.dashboard);

    if (pathname !== '/api/tickets/PROJ-1/code-comment') return undefined;

    const { action } = (await request.json()) as { action: 'resolve' | 'dismiss' };

    if ((await new Promise<'ok' | 'fail'>((settle) => held.push(settle))) === 'fail')
      return Response.json({ error: 'That comment is gone.' }, { status: 409 });

    state.dashboard =
      action === 'dismiss'
        ? withComments({ agentComments: [] })
        : withComments({ resolvedComments: [{ id: comment.id, at: comment.at }] });

    return Response.json(state.dashboard.tickets[0]);
  };

  const answer = async (outcome: 'ok' | 'fail') => {
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => held.shift()?.(outcome));
  };

  return { handleRequest, answer };
};

const Cards = () =>
  useFolderComments(FOLDER).agent.map((card) => (
    <AgentCommentCard key={card.comment.id} folder={FOLDER} {...card} />
  ));

const renderCards = () => {
  const backend = heldComments();
  const queryClient = testQueryClient();

  queryClient.setQueryData(DASHBOARD_KEY, withComments());

  const view = renderComponent(
    <WithRouter>
      <Cards />
    </WithRouter>,
    {
      wrapper: PreferencesProvider,
      queryClient,
      handleRequest: backend.handleRequest,
    },
  );

  const card = () => screen.queryByRole('article', { name: /comment on src\/turret\.ts:4/ });

  return { ...view, backend, queryClient, card };
};

it('resolves a comment the moment it is pressed, and dismisses one at once', async () => {
  const { user, backend, queryClient, card } = renderCards();

  await user.click(screen.getByRole('button', { name: 'Resolve' }));

  expect(card()?.textContent).toContain('Resolved');
  expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();

  await backend.answer('ok');
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(card()?.textContent).toContain('Resolved');

  await user.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(card()).toBeNull();
  await backend.answer('ok');
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(card()).toBeNull();
});

it('puts a refused dismissal back and says why in a toast', async () => {
  const { user, backend, card } = renderCards();

  await user.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(card()).toBeNull();

  await backend.answer('fail');

  await waitFor(() => expect(card()?.textContent).toContain(comment.text));
  expect(Object.values(toastViews.getState())).toEqual([
    expect.objectContaining({
      kind: 'error',
      title: "Couldn't dismiss the comment on src/turret.ts:4",
      detail: 'That comment is gone.',
    }),
  ]);
});

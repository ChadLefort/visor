import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MoveBoardCardInput } from '@visor/shared/tasks/task-board';
import { eventually } from '@visor/testing/eventually.fixture';
import { toastQueue, toastViews } from '@visor/ui/toast';
import { renderToStaticMarkup } from 'react-dom/server';

import { useBoardMove } from './board-hooks';

afterEach(() => {
  mock.restore();
  toastQueue.clear();
});

it('says in a toast why a card did not move, without a Try again that would be refused', async () => {
  const client = new QueryClient();
  const moves: unknown[] = [];

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        moves.push(JSON.parse(String(init?.body)));

        return Response.json({ error: 'The board changed under you.' }, { status: 409 });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  const state: { current?: ReturnType<typeof useBoardMove> } = {};

  const keep = (current: typeof state.current) => (state.current = current);

  const Probe = () => {
    keep(useBoardMove());

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  try {
    const move: MoveBoardCardInput = {
      revision: 3,
      id: 'PROJ-1',
      column: 'Ready',
      beforeId: null,
    };

    state.current?.submit(move);

    const failed = await eventually(() => Object.values(toastViews.getState())[0], {
      message: 'The failed move raised no toast.',
    });

    expect(failed).toMatchObject({
      kind: 'error',
      title: "Couldn't move the card",
      detail: 'The board changed under you.',
    });
    // The same move carries the board's old revision, which the server refuses once it changed.
    expect(failed.action).toBeUndefined();
    expect(moves).toEqual([move]);
  } finally {
    client.clear();
  }
});

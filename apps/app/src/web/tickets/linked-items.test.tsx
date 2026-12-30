/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { testQueryClient } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { useLinkedItems, useLinkedSplits } from './linked-items';

const NO_CHATS: Ticket[] = [];

test('the linked items and splits stay the same while their read loads and when it finds nothing linked', async () => {
  const answer = Promise.withResolvers<Response>();
  const items = new Set<unknown>();
  const splits = new Set<unknown>();
  const queryClient = testQueryClient();

  const Probe = () => {
    const [renders, setRenders] = useState(0);

    items.add(useLinkedItems());
    splits.add(useLinkedSplits(NO_CHATS));

    return (
      <button type="button" onClick={() => setRenders(renders + 1)}>
        Render again
      </button>
    );
  };

  await renderWebComponent(<Probe />, {
    queryClient,
    handleRequest: ({ url }) =>
      new URL(url).pathname === '/api/link/now' ? answer.promise : undefined,
  });

  act(() => screen.getByRole('button', { name: 'Render again' }).click());
  answer.resolve(Response.json([]));
  await waitFor(() =>
    expect(queryClient.getQueryState(['instances', 'now'])?.status).toBe('success'),
  );
  act(() => screen.getByRole('button', { name: 'Render again' }).click());

  expect([items.size, splits.size]).toEqual([1, 1]);
});

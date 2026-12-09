/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { remoteItems } from '@visor/shared/needs-you/priority';
import { testQueryClient } from '@visor/testing/render.fixture';
import { useState } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { remoteInstanceName } from './attention';
import { useLinkedItems, useLinkedSplits } from './linked-items';

const STUDIO = { url: 'https://studio.example.test', name: 'Studio' };

const waitingOn = (url: string) => ({
  key: 'chat-1',
  kind: 'chat' as const,
  summary: 'Ask Studio',
  status: 'waiting' as const,
  updatedAt: '2026-11-16T00:00:00.000Z',
  remoteWaiting: {
    instance: { url, name: 'Somewhere' },
    chat: { key: 'chat-2', summary: 'There' },
    kind: 'question' as const,
  },
});

test('a linked chat waiting elsewhere stays waiting, but opens only on an instance linked here', () => {
  const linked = (url: string) => url === STUDIO.url || url === 'https://den.example.test';

  const [den, elsewhere] = remoteItems([
    {
      instance: STUDIO,
      items: [waitingOn('https://den.example.test'), waitingOn('https://elsewhere.test')],
    },
  ]);

  if (!den || !elsewhere) throw new Error('Both items should be listed.');

  expect(elsewhere.remoteWaiting?.instance.url).toBe('https://elsewhere.test');
  expect(remoteInstanceName(den, linked)).toBe('Somewhere');
  expect(remoteInstanceName(elsewhere, linked)).toBe('Studio');
  expect(remoteInstanceName(den, () => false)).toBe('Studio');
});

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

/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC, PropsWithChildren } from 'react';
import * as z from 'zod/mini';

import { heldAnswers } from './held-answers.fixture';
import { confirmInto, useOptimisticChanges, usePendingChanges } from './useOptimisticChanges';

const KEY = ['cards', 'move'];
const CARDS_KEY = ['cards', 'list'];

const moving = () => {
  const client = testQueryClient();
  const saved = Promise.withResolvers<void>();

  const wrapper: FC<PropsWithChildren> = ({ children }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  const shown = renderHook(() => usePendingChanges(KEY, z.string()), { wrapper });

  const { result } = renderHook(
    () =>
      useOptimisticChanges({
        mutationKey: KEY,
        schema: z.string(),
        send: () => saved.promise,
        confirm: async () => {},
        failed: () => 'move the card',
        refresh: async () => {},
      }),
    { wrapper },
  );

  return { shown, push: result.current.push, saved };
};

test('a change shows everywhere in the step it is made, before any timer runs', async () => {
  const { shown, push, saved } = moving();

  act(() => push('desk to row 8'));

  expect(shown.result.current).toEqual(['desk to row 8']);

  saved.resolve();
  await waitFor(() => expect(shown.result.current).toEqual([]));
});

test('quick changes are sent in order and outlast a read that started before them', async () => {
  const client = testQueryClient();
  const { held, hold, answer } = heldAnswers();

  const apply = (cards: string[], change: string) => {
    const [action, card] = change.split(' ');
    const others = cards.filter((item) => item !== card);

    return action === 'add' && card ? [...others, card] : others;
  };

  const wrapper: FC<PropsWithChildren> = ({ children }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  client.setQueryData<string[]>(CARDS_KEY, []);

  const { result } = renderHook(
    () => {
      const { data = [] } = useQuery<string[]>({
        queryKey: CARDS_KEY,
        staleTime: Infinity,
        queryFn: () => hold('read').then(() => []),
      });

      const { pending, push } = useOptimisticChanges({
        mutationKey: KEY,
        schema: z.string(),
        send: hold,
        confirm: (queries, change) =>
          confirmInto<string[]>(queries, CARDS_KEY, (cards) => apply(cards, change)),
        failed: () => 'change the cards',
        refresh: async () => {},
      });

      return { push, cards: pending.reduce(apply, data) };
    },
    { wrapper },
  );

  act(() => {
    void client.refetchQueries({ queryKey: CARDS_KEY });

    for (const change of ['add desk', 'add lamp', 'remove desk']) result.current.push(change);
  });

  expect(result.current.cards).toEqual(['lamp']);
  await waitFor(() => expect(held.map(({ label }) => label)).toEqual(['read', 'add desk']));

  await answer('add desk');
  await answer('add lamp');
  await answer('read');
  await answer('remove desk');

  await waitFor(() => expect(client.isMutating()).toBe(0));
  expect(client.getQueryData<string[]>(CARDS_KEY)).toEqual(['lamp']);
  expect(result.current.cards).toEqual(['lamp']);
});

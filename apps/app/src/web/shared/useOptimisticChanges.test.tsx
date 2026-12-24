/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC, PropsWithChildren } from 'react';
import * as z from 'zod/mini';

import { useOptimisticChanges, usePendingChanges } from './useOptimisticChanges';

const KEY = ['cards', 'move'];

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

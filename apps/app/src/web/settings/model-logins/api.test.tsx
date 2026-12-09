/** @vitest-environment happy-dom */
import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { useModelLogins } from './api';

afterEach(() => mock.restore());

const status = (login?: 'waiting' | 'done') => ({
  providers: [],
  models: [],
  ...(login ? { login: { provider: 'anthropic', method: 'oauth', status: login } } : {}),
});

it('marks the model pickers stale once a sign-in finishes, and not on later reads', async () => {
  const client = new QueryClient();
  const stale = () => client.getQueryState(['models', 'available'])?.isInvalidated;

  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  client.setQueryData(['models', 'available'], []);
  spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(status('waiting')))
    .mockResolvedValueOnce(Response.json(status('done')))
    .mockResolvedValueOnce(Response.json(status('done')));

  try {
    const { result } = renderHook(() => useModelLogins(), { wrapper });

    await waitFor(() => expect(result.current.data?.login?.status).toBe('waiting'));
    expect(stale()).toBe(false);

    await act(() => result.current.refetch());
    expect(stale()).toBe(true);

    client.setQueryData(['models', 'available'], []);
    await act(() => result.current.refetch());
    expect(stale()).toBe(false);
  } finally {
    client.clear();
  }
});

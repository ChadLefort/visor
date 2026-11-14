import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';

import { modelLoginsOptions } from './api';

afterEach(() => mock.restore());

const status = (login?: 'waiting' | 'done') => ({
  providers: [],
  models: [],
  ...(login ? { login: { provider: 'anthropic', method: 'oauth', status: login } } : {}),
});

it('marks the model pickers stale once a sign-in finishes, and not on later reads', async () => {
  const client = new QueryClient();

  client.setQueryData(['models', 'available'], []);
  spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(status('waiting')))
    .mockResolvedValueOnce(Response.json(status('done')))
    .mockResolvedValueOnce(Response.json(status('done')));

  try {
    await client.fetchQuery({ ...modelLoginsOptions, staleTime: 0 });
    expect(client.getQueryState(['models', 'available'])?.isInvalidated).toBe(false);

    await client.fetchQuery({ ...modelLoginsOptions, staleTime: 0 });
    expect(client.getQueryState(['models', 'available'])?.isInvalidated).toBe(true);

    client.setQueryData(['models', 'available'], []);
    await client.fetchQuery({ ...modelLoginsOptions, staleTime: 0 });
    expect(client.getQueryState(['models', 'available'])?.isInvalidated).toBe(false);
  } finally {
    client.clear();
  }
});

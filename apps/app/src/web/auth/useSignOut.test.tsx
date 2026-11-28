import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';
import { toastQueue, toastViews } from '@visor/ui/toast';
import { renderToStaticMarkup } from 'react-dom/server';

import { recentFolders, rememberFolder } from '~/web/chats/links/folders';
import { SESSION_KEY } from '~/web/data/query-keys';
import { preferences } from '~/web/preferences/store';

import { useSignOut } from './useSignOut';

const saved = memoryStorage();

afterEach(() => {
  mock.restore();
  toastQueue.clear();
});

const mountSignOut = (client: QueryClient) => {
  const state: { current?: ReturnType<typeof useSignOut> } = {};

  const keep = (current: typeof state.current) => (state.current = current);

  const Probe = () => {
    keep(useSignOut());

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  if (!state.current) throw new Error('Sign out hook did not render');

  return state.current;
};

it('uses the normalized auth endpoint and clears owner-scoped client caches without stopping workflows', async () => {
  const client = new QueryClient();

  client.setQueryData(SESSION_KEY, {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'owner' },
  });
  client.setQueryData(['settings'], 'private fixture settings');
  client.setQueryData(['snapshot', 'PROJ-9'], 'fixture execution');

  // What a borrowed browser would otherwise keep: notifications on, and a folder a chat worked in.
  preferences.setState({ notifications: true });
  rememberFolder('/home/owner/notes', '~/notes');
  // Kept by a part of the app this page never opened, so there is no store here to clear it.
  saved.set('visor:browser:history', JSON.stringify({ state: { visited: ['a'] }, version: 1 }));
  // Written to be used again, so they outlast a sign-out.
  saved.set(
    'visor:comments:snippets',
    JSON.stringify({ state: { snippets: ['Why?'] }, version: 1 }),
  );

  const fetch = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ ok: true }));

  const signOut = mountSignOut(client);

  try {
    await signOut.mutateAsync();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/auth/sign-out',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    );
    expect(client.getQueryData(SESSION_KEY)).toEqual({
      authenticated: false,
      requiresAuth: true,
      owner: null,
    });
    expect(client.getQueryData(['settings'])).toBeUndefined();
    expect(client.getQueryData(['snapshot', 'PROJ-9'])).toBeUndefined();
    expect(preferences.getState().notifications).toBe(false);
    expect(recentFolders.getState()).toEqual({ paths: [], labels: {} });
    expect(saved.has('visor:browser:history')).toBe(false);
    expect(saved.has('visor:comments:snippets')).toBe(true);
    expect(saved.has('visor:chats:recent-folders')).toBe(false);
  } finally {
    client.clear();
  }
});

it('says in a toast when signing out fails, and keeps the session', async () => {
  const client = new QueryClient();
  const session = { authenticated: true, requiresAuth: true, owner: { id: 'owner' } };

  client.setQueryData(SESSION_KEY, session);
  spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json({ error: 'The server is away.' }, { status: 503 }),
  );

  try {
    await expect(mountSignOut(client).mutateAsync()).rejects.toThrow();
    expect(Object.values(toastViews.getState())).toEqual([
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't sign out",
        detail: 'The server is away.',
      }),
    ]);
    expect(client.getQueryData(SESSION_KEY)).toEqual(session);
  } finally {
    client.clear();
  }
});

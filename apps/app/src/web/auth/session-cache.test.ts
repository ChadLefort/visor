import { expect, it } from 'bun:test';

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type { Session } from '@visor/shared/auth/auth';

import { SESSION_KEY } from '~/web/data/query-keys';

import { replaceSession } from './session-cache';

it('notifies the mounted session observer on login and logout while discarding owner data', async () => {
  const client = new QueryClient();
  const loggedOut: Session = { authenticated: false, requiresAuth: true, owner: null };

  const loggedIn: Session = {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Fixture Owner' },
  };

  client.setQueryData(SESSION_KEY, loggedOut);

  const observer = new QueryObserver<Session>(client, { queryKey: SESSION_KEY, enabled: false });
  const observed: (Session | undefined)[] = [];
  const unsubscribe = observer.subscribe((result) => observed.push(result.data));
  const query = client.getQueryCache().find({ queryKey: SESSION_KEY });

  try {
    client.setQueryData(['snapshot', 'OLD-1'], { private: true });
    await replaceSession(client, loggedIn);
    expect(observed.at(-1)).toEqual(loggedIn);
    expect(client.getQueryData(['snapshot', 'OLD-1'])).toBeUndefined();
    client.setQueryData(['dashboard'], { private: true });
    await replaceSession(client, loggedOut);
    expect(observed.at(-1)).toEqual(loggedOut);
    expect(client.getQueryData(['dashboard'])).toBeUndefined();
    expect(client.getQueryCache().find({ queryKey: SESSION_KEY })).toBe(query);
  } finally {
    unsubscribe();
    client.clear();
  }
});

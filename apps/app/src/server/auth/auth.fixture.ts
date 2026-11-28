import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openOwnedStore } from '~/server/database/owned-store';

import { bootstrapOwner } from './owner-store';
import { openProfileAuthentication } from './service';

export const createAuthFixture = async (origin = 'http://127.0.0.1:4310') => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-owner-test-'));
  const database = join(directory, 'app.sqlite');
  const credentials = { username: 'fixture.owner', password: 'fixture-only-long-password' };

  try {
    const owner = await bootstrapOwner(
      { database, origin },
      { ...credentials, name: 'Fixture Owner', email: 'owner@example.invalid' },
    );

    const store = await openOwnedStore({ database });

    const auth = await openProfileAuthentication(store, origin);

    return {
      owner,
      credentials,
      database,
      store,
      auth,
      close: async () => {
        auth.close();
        await store.close();
        await rm(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
};

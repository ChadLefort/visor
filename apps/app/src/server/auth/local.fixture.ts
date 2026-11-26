import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { hashKey } from '@/server/auth/key-hash';
import { openOwnedStore } from '@/server/database/owned-store';

import { bootstrapLocalProfile } from './profiles/local-profile';
import { openProfileAuthentication } from './service';

export const createLocalFixture = async (options: { origin?: string } = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-private-launch-'));
  const uid = process.getuid?.() ?? 0;

  const device = {
    credential: join(root, 'keys/device.json'),
    identity: async () => ({ uid, device: hashKey('fixture hardware identity') }),
  };

  const database = join(root, 'profile/local.sqlite');

  const owner = await bootstrapLocalProfile({
    database,
    device,
    owner: { username: 'fixture.owner', name: 'Fixture Owner' },
  });

  const store = await openOwnedStore({ database });
  const origin = options.origin ?? 'http://127.0.0.1:4310';
  const auth = await openProfileAuthentication(store, origin, { device });

  const cookieHeaders = (response: Response) =>
    new Headers({
      cookie: response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(';')[0])
        .join('; '),
      origin,
    });

  const login = async () => {
    const claim = await auth.issuePrivateClaim();
    const response = await auth.redeemPrivateClaim(claim.claim);

    return { headers: cookieHeaders(response), response };
  };

  return {
    root,
    uid,
    database,
    device,
    owner,
    store,
    origin,
    auth,
    login,
    cookieHeaders,
    close: async () => {
      auth.close();
      await store.close();
      await rm(root, { recursive: true, force: true });
    },
  };
};

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { hashKey } from '~/server/auth/key-hash';
import { openOwnedStore } from '~/server/database/owned-store';

import { bootstrapLocalProfile } from './profiles/local-profile';
import { transportHeaders } from './request-policy';
import { openProfileAuthentication } from './service';

/** Headers as the API hands on a request that came from this machine. */
export const fromThisMachine = (init?: HeadersInit) =>
  transportHeaders(new Headers(init), '127.0.0.1');

export const mergeCookies = (current: string, response: Response) => {
  const jar = new Map<string, string>();

  for (const part of current.split(';')) {
    const trimmed = part.trim();
    const index = trimmed.indexOf('=');

    if (index > 0) jar.set(trimmed.slice(0, index), trimmed.slice(index + 1));
  }

  for (const raw of response.headers.getSetCookie()) {
    const [pair = '', ...attrs] = raw.split(';');
    const index = pair.indexOf('=');

    if (index <= 0) continue;

    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();

    if (attrs.some((attr) => /^max-age=0$/i.test(attr.trim())) || value === '') jar.delete(name);
    else jar.set(name, value);
  }

  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
};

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
    fromThisMachine({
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

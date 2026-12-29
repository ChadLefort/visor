import { expect } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createApiHandler } from '~/server/api/api';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { createLocalFixture, fromThisMachine } from './local.fixture';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import { createAuthRoutes } from './route';

export const createPkcePair = () => {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');

  return { verifier, challenge };
};

export const expectShortSessionLifetime = (
  row: { createdAt: Date; expiresAt: Date } | undefined,
) => {
  const lifetimeMs = row!.expiresAt.getTime() - row!.createdAt.getTime();
  const targetMs = SHORT_SESSION_LIFETIME_SECONDS * 1000;

  expect(lifetimeMs).toBeGreaterThanOrEqual(targetMs - 2000);
  expect(lifetimeMs).toBeLessThanOrEqual(targetMs + 2000);
};

export const createAuthRoutesFixture = async ({
  origin,
  publicOrigins = async () => [],
}: { origin?: string; publicOrigins?: () => Promise<string[]> } = {}) => {
  const f = await createLocalFixture({ origin });

  const routes = createAuthRoutes({
    auth: f.auth,
    authenticated: async (request) =>
      Boolean(await f.auth.session(request.headers, request.signal)),
    closeStreams: () => {},
    signedOut: () => {},
    publicOrigins,
  });

  const send = (path: string, options: { method?: string; body?: object; cookie?: string } = {}) =>
    routes.app.fetch(
      new Request(`${f.origin}${path}`, {
        method: options.method ?? 'POST',
        headers: fromThisMachine({
          origin: f.origin,
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        }),
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }),
      { address: '127.0.0.1' },
    );

  return { ...f, send, clearAttempts: routes.clearAttempts };
};

export const createAuthApiFixture = async (options?: { origin?: string }) => {
  const f = await createLocalFixture(options);
  const config = loadConfig({ PUBLIC_ORIGIN: f.origin });

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
  });

  const api = createApiHandler(app, config, f.auth);

  const send = (
    path: string,
    options: {
      method?: string;
      body?: object;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) =>
    api.fetch(
      new Request(`${f.origin}${path}`, {
        method: options.method ?? 'POST',
        headers: {
          host: new URL(f.origin).host,
          ...(options.method === 'GET' ? {} : { origin: f.origin }),
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.body ? { 'content-type': 'application/json' } : {}),
          ...options.headers,
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      }),
      '127.0.0.1',
    );

  return {
    ...f,
    send,
    close: async () => {
      await api.close();
      await app.close();
      await f.close();
    },
  };
};

import type { AuthenticationSource } from '@visor/shared/auth/auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { BetterAuthOptions } from 'better-auth/minimal';

import type { OwnedStore } from '~/server/database/owned-store';
import * as schema from '~/server/database/schema';

import { SESSION_LIFETIME_SECONDS } from './policy';
import { cameOverNetwork } from './request-policy';

export const AUTH_COOKIE_PREFIX = 'visor';

export const recordSession = (
  store: OwnedStore,
  session: { sessionId: string; source: AuthenticationSource; deviceId: string | null },
  headers: Headers | undefined,
) =>
  store.db
    .insert(schema.sessionContext)
    .values({ ...session, loopback: !cameOverNetwork(headers ?? new Headers()) })
    .run();

export const baseAuthOptions = (
  input: { store: OwnedStore; origin: string; secret: string },
  overrides: {
    freshAge?: number;
    cookies?: NonNullable<BetterAuthOptions['advanced']>['cookies'];
  } = {},
): BetterAuthOptions => ({
  appName: 'Visor',
  baseURL: input.origin,
  basePath: '/api/auth',
  secret: input.secret,
  database: drizzleAdapter(input.store.db, { provider: 'sqlite', schema }),
  logger: { disabled: true },
  session: {
    expiresIn: SESSION_LIFETIME_SECONDS,
    ...(overrides.freshAge !== undefined ? { freshAge: overrides.freshAge } : {}),
    cookieCache: { enabled: false },
    disableSessionRefresh: true,
  },
  trustedOrigins: [input.origin],
  // The HTTP boundary limits attempts using the transport address, never forwarded headers.
  rateLimit: { enabled: false },
  advanced: {
    ipAddress: { disableIpTracking: true },
    useSecureCookies: input.origin.startsWith('https:'),
    cookiePrefix: AUTH_COOKIE_PREFIX,
    defaultCookieAttributes: { httpOnly: true, sameSite: 'strict', path: '/' },
    ...(overrides.cookies ? { cookies: overrides.cookies } : {}),
  },
});

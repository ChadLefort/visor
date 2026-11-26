import { SESSION_COOKIE_SUFFIX } from '@visor/shared/auth';
import { eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { session } from '@/server/database/schema';

import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';

/** Copies every Set-Cookie header from a Better Auth response onto a fresh Headers instance. */
export const copySetCookies = (response: Response, target = new Headers()) => {
  for (const cookie of response.headers.getSetCookie()) target.append('Set-Cookie', cookie);

  return target;
};

/**
 * Strips persistence attributes from the session_token Set-Cookie header so the browser drops it
 * when closed, matching Better Auth's password rememberMe: false behavior.
 */
const stripSessionCookieMaxAge = (headers: Headers) => {
  const cookies = headers.getSetCookie();

  if (!cookies.length) return headers;

  headers.delete('Set-Cookie');

  for (const cookie of cookies) {
    const name = cookie.split('=', 1)[0] ?? '';

    if (!name.endsWith(SESSION_COOKIE_SUFFIX)) {
      headers.append('Set-Cookie', cookie);
      continue;
    }

    const parts = cookie
      .split(';')
      .map((part) => part.trim())
      .filter((part) => !/^max-age=/i.test(part) && !/^expires=/i.test(part));

    headers.append('Set-Cookie', parts.join('; '));
  }

  return headers;
};

/** Shortens a freshly created session row to the 24-hour non-remembered lifetime. */
const applyShortSessionLifetime = (
  store: Pick<OwnedStore, 'db'>,
  sessionId: string,
  now = Date.now(),
) => {
  store.db
    .update(session)
    .set({ expiresAt: new Date(now + SHORT_SESSION_LIFETIME_SECONDS * 1000) })
    .where(eq(session.id, sessionId))
    .run();
};

/** Shortens a newly created session to 24h and strips Max-Age/Expires from its Set-Cookie header. */
export const shortenSessionResponse = (
  store: Pick<OwnedStore, 'db'>,
  sessionId: string,
  response: Response,
) => {
  applyShortSessionLifetime(store, sessionId);

  const headers = stripSessionCookieMaxAge(copySetCookies(response));

  for (const [key, value] of response.headers.entries()) {
    if (key.toLowerCase() !== 'set-cookie') headers.set(key, value);
  }

  return new Response(response.body, { status: response.status, headers });
};

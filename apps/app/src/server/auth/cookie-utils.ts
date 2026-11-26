import { APIError, createAuthMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';

/** Copies every Set-Cookie header from a Better Auth response onto a fresh Headers instance. */
export const copySetCookies = (response: Response, target = new Headers()) => {
  for (const cookie of response.headers.getSetCookie()) target.append('Set-Cookie', cookie);

  return target;
};

const scrubCookies = (headers: Headers | undefined, names: readonly string[]) => {
  if (!headers) return;

  const kept = headers
    .getSetCookie()
    .filter((entry) => !names.some((name) => entry.startsWith(`${name}=`)));

  headers.delete('set-cookie');

  for (const entry of kept) headers.append('set-cookie', entry);
};

/**
 * Better Auth after-hook for endpoints that call `setSessionCookie(ctx, data)` without a
 * `dontRememberMe` flag (passkey verification and OAuth callback). Re-emits the session cookie and
 * Better Auth's signed `dont_remember` cookie through `setSessionCookie` so subsequent session
 * rotations (e.g. 2FA enable/disable) preserve the short-session choice.
 */
export const applyRememberMeHook = (shouldRemember: () => boolean | undefined) =>
  createAuthMiddleware(async (ctx) => {
    const rememberMe = shouldRemember();
    const created = ctx.context.newSession;

    if (rememberMe === undefined || !created) return;

    const { sessionToken, dontRememberToken } = ctx.context.authCookies;
    const names = [sessionToken.name, dontRememberToken.name];

    scrubCookies(ctx.context.responseHeaders, names);

    if (
      ctx.context.returned instanceof APIError &&
      ctx.context.returned.headers instanceof Headers
    ) {
      scrubCookies(ctx.context.returned.headers, names);
    }

    await setSessionCookie(ctx, created, !rememberMe);
  });

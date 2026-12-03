import {
  AUTH_ENDPOINTS,
  isPasskeyOriginSupported,
  MOBILE_PASSKEY_PAGE,
  MOBILE_SIGN_IN_ERROR_CODES,
  PasskeyRenameSchema,
  PasskeyStartAuthenticateSchema,
  PasskeyStartRegisterSchema,
  PasskeyVerifyAuthenticateSchema,
  PasskeyVerifyMobileSchema,
  PasskeyVerifyRegisterSchema,
  PkceCodeChallengeSchema,
} from '@visor/shared/auth/auth';
import { isLoopbackHost } from '@visor/shared/network';
import { Hono } from 'hono';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { json, readBody } from '~/lib/http/response.server';

import { tooManyAttempts } from './attempts';
import type { Attempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import { mobileCallback, mobileCallbackUrl, redirectResponse } from './mobile-sign-in';
import { PASSKEY_ORIGIN_UNSUPPORTED } from './passkey-engine';
import { confirmPassword } from './password-confirmation';
import type { ProfileAuthentication } from './service';
import { signedInSession } from './signed-in-session';

type ResolvePasskeyOrigins = () => Promise<string[]>;

const resolvePasskeyOrigin = async (
  requested: string | undefined,
  origins: ResolvePasskeyOrigins,
): Promise<{ origin: string } | { error: Response }> => {
  const allowed = await origins();

  if (requested) {
    let normalized: string;

    try {
      normalized = new URL(requested).origin;
    } catch {
      return { error: json(400, { error: PASSKEY_ORIGIN_UNSUPPORTED }) };
    }

    if (!isPasskeyOriginSupported(normalized)) {
      return { error: json(400, { error: PASSKEY_ORIGIN_UNSUPPORTED }) };
    }

    if (!allowed.includes(normalized)) {
      return {
        error: json(400, {
          error: `Passkeys need ${normalized} configured under Settings -> Instances (Use my own address instead) or PUBLIC_ORIGIN.`,
        }),
      };
    }

    return { origin: normalized };
  }

  const fallback = allowed[0];

  if (!fallback) return { error: json(400, { error: PASSKEY_ORIGIN_UNSUPPORTED }) };

  return { origin: fallback };
};

const passkeyErrorResponse = (response: Response, fallback: string) => {
  const headers = copySetCookies(response);

  if (response.status >= 500) {
    return json(500, { error: 'Passkey authentication is temporarily unavailable.' }, headers);
  }

  return json(response.status === 401 ? 401 : 400, { error: fallback }, headers);
};

type PasskeyRoute = {
  auth: ProfileAuthentication;
  attempts: Attempts;
  origins: ResolvePasskeyOrigins;
};

const registrationOrigin = async (
  request: Request,
  { auth, origins }: PasskeyRoute,
  requested: string | undefined,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return { error: json(401, { error: 'Sign in to register a passkey.' }) };
  }

  return resolvePasskeyOrigin(requested, origins);
};

const handleRegisterOptions = async (request: Request, route: PasskeyRoute, address: string) => {
  const parsed = PasskeyStartRegisterSchema.safeParse(await readBody(request));

  if (!parsed.success) {
    return json(400, { error: 'Provide your current password and a valid passkey name.' });
  }

  const resolved = await registrationOrigin(request, route, parsed.data.origin);

  if ('error' in resolved) return resolved.error;

  const refused = await confirmPassword(
    route.auth,
    route.attempts,
    address,
    parsed.data.password,
    request.signal,
  );

  if (refused) return refused;

  const response = await route.auth.passkey.registerOptions(
    request.headers,
    parsed.data.name,
    request.signal,
    resolved.origin,
  );

  if (!response.ok) return passkeyErrorResponse(response, 'Could not start passkey registration.');

  return json(200, await response.json(), copySetCookies(response));
};

const handleRegisterVerify = async (request: Request, route: PasskeyRoute) => {
  const parsed = PasskeyVerifyRegisterSchema.safeParse(await readBody(request, 65_536));

  if (!parsed.success) {
    return json(400, { error: 'Provide a valid passkey registration response.' });
  }

  const resolved = await registrationOrigin(request, route, parsed.data.origin);

  if ('error' in resolved) return resolved.error;

  const result = await route.auth.passkey.verifyRegistration(
    request.headers,
    { response: parsed.data.response, name: parsed.data.name, origin: resolved.origin },
    request.signal,
  );

  if (!result.response.ok || !result.passkey) {
    return passkeyErrorResponse(result.response, 'Passkey registration could not be verified.');
  }

  return json(200, { passkey: result.passkey }, copySetCookies(result.response));
};

const handleAuthenticateOptions = async (
  request: Request,
  { auth, attempts, origins }: PasskeyRoute,
  address: string,
) => {
  const parsed = PasskeyStartAuthenticateSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Passkey challenge takes no input.' });

  if (!attempts.take(`passkey-challenge:${address}`)) return tooManyAttempts();

  const resolved = await resolvePasskeyOrigin(parsed.data.origin, origins);

  if ('error' in resolved) return resolved.error;

  const response = await auth.passkey.authenticateOptions(
    request.headers,
    request.signal,
    resolved.origin,
  );

  if (!response.ok) {
    return passkeyErrorResponse(response, 'Could not start passkey authentication.');
  }

  return json(200, await response.json(), copySetCookies(response));
};

const handleAuthenticateVerify = async (request: Request, { auth, origins }: PasskeyRoute) => {
  const parsed = PasskeyVerifyAuthenticateSchema.safeParse(await readBody(request, 65_536));

  if (!parsed.success) return json(400, { error: 'Provide a valid passkey assertion.' });

  const resolved = await resolvePasskeyOrigin(parsed.data.origin, origins);

  if ('error' in resolved) return resolved.error;

  const response = await auth.passkey.verifyAuthentication(
    request.headers,
    {
      response: parsed.data.response,
      rememberMe: parsed.data.rememberMe,
      origin: resolved.origin,
    },
    request.signal,
  );

  if (!response.ok) return passkeyErrorResponse(response, 'Passkey sign-in failed.');

  return json(200, await signedInSession(auth), copySetCookies(response));
};

export const phonePasskeyOrigin = (allowed: string[]) =>
  allowed.find((origin) => !isLoopbackHost(new URL(origin).hostname));

const handleMobileStart = async (
  request: Request,
  { auth, attempts, origins }: PasskeyRoute,
  address: string,
) => {
  const search = new URL(request.url).searchParams;
  const codeChallenge = search.get('code_challenge') ?? '';

  if (
    search.get('code_challenge_method') !== 'S256' ||
    !PkceCodeChallengeSchema.safeParse(codeChallenge).success
  ) {
    return mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.invalidRequest });
  }

  if (!attempts.take(`passkey-mobile-start:${address}`)) return tooManyAttempts();

  const origin = phonePasskeyOrigin(await origins());

  if (!origin || (await auth.passkey.list(request.signal)).length === 0) {
    return mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.passkeyUnavailable });
  }

  return redirectResponse(
    `${origin}${MOBILE_PASSKEY_PAGE}?${new URLSearchParams({ code_challenge: codeChallenge })}`,
    undefined,
    302,
  );
};

const handleMobileVerify = async (request: Request, { auth, origins }: PasskeyRoute) => {
  const parsed = PasskeyVerifyMobileSchema.safeParse(await readBody(request, 65_536));

  if (!parsed.success) return json(400, { error: 'Provide a valid passkey assertion.' });

  const resolved = await resolvePasskeyOrigin(parsed.data.origin, origins);

  if ('error' in resolved) return resolved.error;

  const { response, claim } = await auth.passkey.verifyForPhone(
    request.headers,
    { ...parsed.data, origin: resolved.origin },
    request.signal,
  );

  if (!claim) {
    return json(response.status >= 500 ? 500 : 401, { error: 'Passkey sign-in failed.' });
  }

  return json(200, { url: mobileCallbackUrl({ claim }) });
};

export const createPasskeyRoutes = (route: PasskeyRoute, closeStreams: () => void) => {
  const { auth } = route;

  return new Hono<PublicEnv>()
    .get('/api/auth/passkey/list', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal))) {
        return json(401, { error: 'Sign in to view passkeys.' });
      }

      return c.json({ passkeys: await auth.passkey.list(c.req.raw.signal) });
    })
    .post('/api/auth/passkey/register/options', (c) =>
      handleRegisterOptions(c.req.raw, route, c.env.address),
    )
    .post('/api/auth/passkey/register/verify', (c) => handleRegisterVerify(c.req.raw, route))
    .patch('/api/auth/passkey/:id', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal))) {
        return json(401, { error: 'Sign in to rename a passkey.' });
      }

      const parsed = PasskeyRenameSchema.safeParse(await readBody(c.req.raw));

      if (!parsed.success) return json(400, { error: 'Provide a valid passkey name.' });

      const passkey = await auth.passkey.rename(
        c.req.param('id'),
        parsed.data.name,
        c.req.raw.signal,
      );

      if (!passkey) return json(404, { error: 'Passkey not found.' });

      return c.json({ passkey });
    })
    .delete('/api/auth/passkey/:id', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal))) {
        return json(401, { error: 'Sign in to delete a passkey.' });
      }

      const deleted = await auth.passkey.remove(
        c.req.param('id'),
        c.req.raw.headers,
        c.req.raw.signal,
      );

      if (!deleted) return json(404, { error: 'Passkey not found.' });

      closeStreams();

      return c.json({ deleted: true });
    })
    .post('/api/auth/passkey/authenticate/options', (c) =>
      handleAuthenticateOptions(c.req.raw, route, c.env.address),
    )
    .post('/api/auth/passkey/authenticate/verify', (c) =>
      handleAuthenticateVerify(c.req.raw, route),
    )
    .get(AUTH_ENDPOINTS.passkeyMobileStart, (c) =>
      handleMobileStart(c.req.raw, route, c.env.address),
    )
    .post('/api/auth/passkey/mobile/verify', (c) => handleMobileVerify(c.req.raw, route));
};

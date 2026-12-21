import {
  AUTH_ENDPOINTS,
  isPasskeyOriginSupported,
  MOBILE_SIGN_IN_ERROR_CODES,
  MOBILE_SIGN_IN_PAGE,
  PasskeyRenameSchema,
  PasskeyStartAuthenticateSchema,
  PasskeyStartRegisterSchema,
  PasskeyVerifyAuthenticateSchema,
  PasskeyVerifyMobileSchema,
  PasskeyVerifyRegisterSchema,
} from '@visor/shared/auth/auth';
import { MOBILE_LOOPBACK_CALLBACK } from '@visor/shared/auth/mobile-callback';
import { isLoopbackHost } from '@visor/shared/network';
import { Hono } from 'hono';
import type * as z from 'zod';

import { jsonBody } from '~/lib/http/middleware.server';
import type { PublicEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import type { RateLimit } from '~/server/runtime/rate-limit';

import { tooManyAttempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import {
  mobileCallback,
  mobileCallbackUrl,
  parseMobileStartRequest,
  redirectResponse,
} from './mobile-sign-in';
import { PASSKEY_ORIGIN_UNSUPPORTED } from './passkey-engine';
import { confirmPassword } from './password-confirmation';
import type { ProfileAuthentication } from './service';
import { signedInOwner, signedInSession } from './signed-in-session';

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
  attempts: RateLimit;
  origins: ResolvePasskeyOrigins;
};

const handleRegisterOptions = async (
  request: Request,
  { auth, attempts, origins }: PasskeyRoute,
  address: string,
  input: z.output<typeof PasskeyStartRegisterSchema>,
) => {
  const resolved = await resolvePasskeyOrigin(input.origin, origins);

  if ('error' in resolved) return resolved.error;

  const refused = await confirmPassword(auth, attempts, address, input.password, request.signal);

  if (refused) return refused;

  const response = await auth.passkey.registerOptions(
    request.headers,
    input.name,
    request.signal,
    resolved.origin,
  );

  if (!response.ok) return passkeyErrorResponse(response, 'Could not start passkey registration.');

  return json(200, await response.json(), copySetCookies(response));
};

const handleRegisterVerify = async (
  request: Request,
  { auth, origins }: PasskeyRoute,
  input: z.output<typeof PasskeyVerifyRegisterSchema>,
) => {
  const resolved = await resolvePasskeyOrigin(input.origin, origins);

  if ('error' in resolved) return resolved.error;

  const result = await auth.passkey.verifyRegistration(
    request.headers,
    { response: input.response, name: input.name, origin: resolved.origin },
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
  requested: string | undefined,
) => {
  if (!attempts.take(`passkey-challenge:${address}`)) return tooManyAttempts();

  const resolved = await resolvePasskeyOrigin(requested, origins);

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

const handleAuthenticateVerify = async (
  request: Request,
  { auth, origins }: PasskeyRoute,
  input: z.output<typeof PasskeyVerifyAuthenticateSchema>,
) => {
  const resolved = await resolvePasskeyOrigin(input.origin, origins);

  if ('error' in resolved) return resolved.error;

  const response = await auth.passkey.verifyAuthentication(
    request.headers,
    {
      response: input.response,
      rememberMe: input.rememberMe,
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
  const parsed = parseMobileStartRequest(new URL(request.url).searchParams);

  if (!parsed.ok) return parsed.response;

  const { codeChallenge, callback } = parsed;

  if (!attempts.take(`passkey-mobile-start:${address}`)) return tooManyAttempts();

  const origin = phonePasskeyOrigin(await origins());

  if (!origin || (await auth.passkey.list(request.signal)).length === 0) {
    return mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.passkeyUnavailable }, callback);
  }

  const next = new URLSearchParams({
    code_challenge: codeChallenge,
    ...(callback ? { [MOBILE_LOOPBACK_CALLBACK.param]: callback } : {}),
  });

  return redirectResponse(`${origin}${MOBILE_SIGN_IN_PAGE}?${next}`, undefined, 302);
};

const handleMobileVerify = async (
  request: Request,
  { auth, origins }: PasskeyRoute,
  input: z.output<typeof PasskeyVerifyMobileSchema>,
) => {
  const resolved = await resolvePasskeyOrigin(input.origin, origins);

  if ('error' in resolved) return resolved.error;

  const { response, claim } = await auth.passkey.verifyForPhone(
    request.headers,
    { ...input, origin: resolved.origin },
    request.signal,
  );

  if (!claim) {
    return json(response.status >= 500 ? 500 : 401, { error: 'Passkey sign-in failed.' });
  }

  return json(200, { url: mobileCallbackUrl({ claim }, input.callback) });
};

const ASSERTION_ERROR = 'Provide a valid passkey assertion.';

export const createPasskeyRoutes = (route: PasskeyRoute, closeStreams: () => void) => {
  const { auth } = route;
  const registerGate = signedInOwner(auth, 'Sign in to register a passkey.');

  return new Hono<PublicEnv>()
    .get(AUTH_ENDPOINTS.passkeyList, signedInOwner(auth, 'Sign in to view passkeys.'), async (c) =>
      c.json({ passkeys: await auth.passkey.list(c.req.raw.signal) }),
    )
    .post(
      AUTH_ENDPOINTS.passkeyRegisterOptions,
      registerGate,
      jsonBody(PasskeyStartRegisterSchema, {
        message: 'Provide your current password and a valid passkey name.',
      }),
      (c) => handleRegisterOptions(c.req.raw, route, c.env.address, c.req.valid('json')),
    )
    .post(
      AUTH_ENDPOINTS.passkeyRegisterVerify,
      registerGate,
      jsonBody(PasskeyVerifyRegisterSchema, {
        message: 'Provide a valid passkey registration response.',
      }),
      (c) => handleRegisterVerify(c.req.raw, route, c.req.valid('json')),
    )
    .patch(
      `${AUTH_ENDPOINTS.passkey}/:id`,
      signedInOwner(auth, 'Sign in to rename a passkey.'),
      jsonBody(PasskeyRenameSchema, { message: 'Provide a valid passkey name.' }),
      async (c) => {
        const passkey = await auth.passkey.rename(
          c.req.param('id'),
          c.req.valid('json').name,
          c.req.raw.signal,
        );

        if (!passkey) return json(404, { error: 'Passkey not found.' });

        return c.json({ passkey });
      },
    )
    .delete(
      `${AUTH_ENDPOINTS.passkey}/:id`,
      signedInOwner(auth, 'Sign in to delete a passkey.'),
      async (c) => {
        const deleted = await auth.passkey.remove(
          c.req.param('id'),
          c.req.raw.headers,
          c.req.raw.signal,
        );

        if (!deleted) return json(404, { error: 'Passkey not found.' });

        closeStreams();

        return c.json({ deleted: true });
      },
    )
    .post(
      AUTH_ENDPOINTS.passkeyAuthenticateOptions,
      jsonBody(PasskeyStartAuthenticateSchema, { message: 'Passkey challenge takes no input.' }),
      (c) => handleAuthenticateOptions(c.req.raw, route, c.env.address, c.req.valid('json').origin),
    )
    .post(
      AUTH_ENDPOINTS.passkeyAuthenticateVerify,
      jsonBody(PasskeyVerifyAuthenticateSchema, { message: ASSERTION_ERROR }),
      (c) => handleAuthenticateVerify(c.req.raw, route, c.req.valid('json')),
    )
    .get(AUTH_ENDPOINTS.passkeyMobileStart, (c) =>
      handleMobileStart(c.req.raw, route, c.env.address),
    )
    .post(
      AUTH_ENDPOINTS.passkeyMobileVerify,
      jsonBody(PasskeyVerifyMobileSchema, { message: ASSERTION_ERROR }),
      (c) => handleMobileVerify(c.req.raw, route, c.req.valid('json')),
    );
};

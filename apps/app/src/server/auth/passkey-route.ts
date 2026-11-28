import {
  isPasskeyOriginSupported,
  PasskeyRenameSchema,
  PasskeyStartAuthenticateSchema,
  PasskeyStartRegisterSchema,
  PasskeyVerifyAuthenticateSchema,
  PasskeyVerifyRegisterSchema,
} from '@visor/shared/auth';
import { Hono } from 'hono';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { json, readBody } from '@/lib/http/response.server';

import { type Attempts, tooManyAttempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import { PASSKEY_ORIGIN_UNSUPPORTED } from './passkey-engine';
import { confirmPassword } from './password-confirmation';
import type { ProfileAuthentication } from './service';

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

    if (!isPasskeyOriginSupported(normalized))
      return { error: json(400, { error: PASSKEY_ORIGIN_UNSUPPORTED }) };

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

  if (response.status >= 500)
    return json(500, { error: 'Passkey authentication is temporarily unavailable.' }, headers);

  return json(response.status === 401 ? 401 : 400, { error: fallback }, headers);
};

type PasskeyRoute = {
  auth: ProfileAuthentication;
  attempts: Attempts;
  origins: ResolvePasskeyOrigins;
};

// Registering is the signed-in owner's, on an origin passkeys work at.
const registrationOrigin = async (
  request: Request,
  { auth, origins }: PasskeyRoute,
  requested: string | undefined,
) => {
  if (!(await auth.session(request.headers, request.signal)))
    return { error: json(401, { error: 'Sign in to register a passkey.' }) };

  return resolvePasskeyOrigin(requested, origins);
};

const handleRegisterOptions = async (request: Request, route: PasskeyRoute, address: string) => {
  const parsed = PasskeyStartRegisterSchema.safeParse(await readBody(request));

  if (!parsed.success)
    return json(400, { error: 'Provide your current password and a valid passkey name.' });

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

  if (!parsed.success)
    return json(400, { error: 'Provide a valid passkey registration response.' });

  const resolved = await registrationOrigin(request, route, parsed.data.origin);

  if ('error' in resolved) return resolved.error;

  const result = await route.auth.passkey.verifyRegistration(
    request.headers,
    { response: parsed.data.response, name: parsed.data.name, origin: resolved.origin },
    request.signal,
  );

  if (!result.response.ok || !result.passkey)
    return passkeyErrorResponse(result.response, 'Passkey registration could not be verified.');

  return json(200, { passkey: result.passkey }, copySetCookies(result.response));
};

const handleAuthenticateOptions = async (
  request: Request,
  { auth, attempts, origins }: PasskeyRoute,
  address: string,
) => {
  const parsed = PasskeyStartAuthenticateSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Passkey challenge takes no input.' });

  // Each challenge is a saved row, asked for before anyone has signed in.
  if (!attempts.take(`passkey-challenge:${address}`)) return tooManyAttempts();

  const resolved = await resolvePasskeyOrigin(parsed.data.origin, origins);

  if ('error' in resolved) return resolved.error;

  const response = await auth.passkey.authenticateOptions(
    request.headers,
    request.signal,
    resolved.origin,
  );

  if (!response.ok)
    return passkeyErrorResponse(response, 'Could not start passkey authentication.');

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

  return json(
    200,
    { authenticated: true, requiresAuth: true, owner: auth.owner },
    copySetCookies(response),
  );
};

export const createPasskeyRoutes = (route: PasskeyRoute, closeStreams: () => void) => {
  const { auth } = route;

  return new Hono<PublicEnv>()
    .get('/api/auth/passkey/list', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal)))
        return json(401, { error: 'Sign in to view passkeys.' });

      return c.json({ passkeys: await auth.passkey.list(c.req.raw.signal) });
    })
    .post('/api/auth/passkey/register/options', (c) =>
      handleRegisterOptions(c.req.raw, route, c.env.address),
    )
    .post('/api/auth/passkey/register/verify', (c) => handleRegisterVerify(c.req.raw, route))
    .patch('/api/auth/passkey/:id', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal)))
        return json(401, { error: 'Sign in to rename a passkey.' });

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
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal)))
        return json(401, { error: 'Sign in to delete a passkey.' });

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
    );
};

import {
  isPasskeyOriginSupported,
  PasskeyRenameSchema,
  PasskeyStartAuthenticateSchema,
  PasskeyStartRegisterSchema,
} from '@visor/shared/auth';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { json, readBody } from '@/lib/http/response.server';

import { copySetCookies } from './cookie-utils';
import { PASSKEY_ORIGIN_UNSUPPORTED } from './passkey-engine';
import type { ProfileAuthentication } from './service';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const RegisterVerifySchema = z.strictObject({
  name: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(80))),
  origin: z.optional(z.string().check(z.maxLength(256))),
  response: z.unknown(),
});

const AuthenticateVerifySchema = z.strictObject({
  origin: z.optional(z.string().check(z.maxLength(256))),
  response: z.unknown(),
  rememberMe: z.optional(z.boolean()),
});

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

const handleRegisterOptions = async (
  request: Request,
  auth: ProfileAuthentication,
  origins: ResolvePasskeyOrigins,
) => {
  if (!(await auth.session(request.headers, request.signal)))
    return json(401, { error: 'Sign in to register a passkey.' });

  const parsed = PasskeyStartRegisterSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Provide a valid passkey name.' });

  const resolved = await resolvePasskeyOrigin(parsed.data.origin, origins);

  if ('error' in resolved) return resolved.error;

  const response = await auth.passkey.registerOptions(
    request.headers,
    parsed.data.name,
    request.signal,
    resolved.origin,
  );

  if (!response.ok) return passkeyErrorResponse(response, 'Could not start passkey registration.');

  return json(200, await response.json(), copySetCookies(response));
};

const handleRegisterVerify = async (
  request: Request,
  auth: ProfileAuthentication,
  origins: ResolvePasskeyOrigins,
) => {
  if (!(await auth.session(request.headers, request.signal)))
    return json(401, { error: 'Sign in to register a passkey.' });

  const parsed = RegisterVerifySchema.safeParse(await readBody(request, 65_536));

  if (!parsed.success || !isRecord(parsed.data.response))
    return json(400, { error: 'Provide a valid passkey registration response.' });

  const resolved = await resolvePasskeyOrigin(parsed.data.origin, origins);

  if ('error' in resolved) return resolved.error;

  const result = await auth.passkey.verifyRegistration(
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
  auth: ProfileAuthentication,
  origins: ResolvePasskeyOrigins,
) => {
  const parsed = PasskeyStartAuthenticateSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Passkey challenge takes no input.' });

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

const handleAuthenticateVerify = async (
  request: Request,
  auth: ProfileAuthentication,
  origins: ResolvePasskeyOrigins,
) => {
  const parsed = AuthenticateVerifySchema.safeParse(await readBody(request, 65_536));

  if (!parsed.success || !isRecord(parsed.data.response))
    return json(400, { error: 'Provide a valid passkey assertion.' });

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

export const createPasskeyRoutes = (
  auth: ProfileAuthentication,
  closeStreams: () => void,
  origins: ResolvePasskeyOrigins = async () =>
    isPasskeyOriginSupported(auth.origin) ? [auth.origin] : [],
) =>
  new Hono<PublicEnv>()
    .get('/api/auth/passkey/list', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal)))
        return json(401, { error: 'Sign in to view passkeys.' });

      return c.json({ passkeys: await auth.passkey.list(c.req.raw.signal) });
    })
    .post('/api/auth/passkey/register/options', (c) =>
      handleRegisterOptions(c.req.raw, auth, origins),
    )
    .post('/api/auth/passkey/register/verify', (c) =>
      handleRegisterVerify(c.req.raw, auth, origins),
    )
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
      handleAuthenticateOptions(c.req.raw, auth, origins),
    )
    .post('/api/auth/passkey/authenticate/verify', (c) =>
      handleAuthenticateVerify(c.req.raw, auth, origins),
    );

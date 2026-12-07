import { getLogger } from '@logtape/logtape';
import {
  AUTH_ENDPOINTS,
  ChangePasswordSchema,
  isPasskeyOriginSupported,
  NoInputSchema,
  PASSWORD_LENGTH,
  PHOTO_URL,
  PhotoInputSchema,
  RenameOwnerSchema,
  SERVER_API_LEVEL,
  SetPasswordSchema,
  SignInSchema,
  TWO_FACTOR_METHODS,
} from '@visor/shared/auth/auth';
import { LINKED_SIGN_IN_PATH } from '@visor/shared/link/link';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import * as z from 'zod';

import { failure } from '~/lib/http/middleware.server';
import type { PublicEnv } from '~/lib/http/middleware.server';
import { json, readBody } from '~/lib/http/response.server';
import { handleLinkedSignIn } from '~/server/auth/profiles/linked-sign-in-route';
import type { ProfileAuthentication } from '~/server/auth/service';

import { createAttempts, passwordAttempt, tooManyAttempts } from './attempts';
import type { Attempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import { createOidcCrossSiteRoutes, createOidcRoutes } from './oidc-route';
import { createPasskeyRoutes, phonePasskeyOrigin } from './passkey-route';
import { confirmPassword } from './password-confirmation';
import { photoVersion, signedInSession } from './signed-in-session';
import { createTwoFactorRoutes } from './two-factor-route';

const logger = getLogger(['visor', 'auth', 'route']);

const SignInAnswerSchema = z.object({ twoFactorRedirect: z.optional(z.boolean()) });

const signInResponse = async (response: Response, auth: ProfileAuthentication) => {
  if (response.status >= 500) {
    logger.error('Authentication answered {status}.', { status: response.status });

    return json(500, { error: 'Authentication is temporarily unavailable. Try again shortly.' });
  }

  const headers = copySetCookies(response);

  if (!response.ok) return json(401, { error: 'Invalid username or password.' }, headers);

  let payload: z.infer<typeof SignInAnswerSchema> | undefined;

  try {
    payload = SignInAnswerSchema.safeParse(await response.json()).data;
  } catch {
    payload = undefined;
  }

  if (payload?.twoFactorRedirect === true) {
    return json(200, { twoFactorRedirect: true, twoFactorMethods: TWO_FACTOR_METHODS }, headers);
  }

  return json(200, await signedInSession(auth), headers);
};

const setPassword = async (
  request: Request,
  input: Record<string, unknown>,
  auth: ProfileAuthentication,
) => {
  const parsed = SetPasswordSchema.safeParse(input);

  if (!parsed.success) return json(400, { error: `Use a password of ${PASSWORD_LENGTH}.` });

  const metadata = await auth.metadata(request.headers);

  if (
    metadata.passwordConfigured ||
    metadata.authSource !== 'trusted-local' ||
    metadata.localTrust !== 'enabled'
  ) {
    return json(409, {
      error: 'Password setup requires the verified local owner without an existing password.',
    });
  }

  await auth.setPassword(request.headers, parsed.data.password);

  return json(200, { ok: true });
};

const savePhoto = async (input: Record<string, unknown>, auth: ProfileAuthentication) => {
  const parsed = PhotoInputSchema.safeParse(input);
  const encoded = parsed.success ? PHOTO_URL.exec(parsed.data.photo)?.[1] : undefined;

  if (!encoded) return json(400, { error: 'Use a PNG, JPEG or WebP photo.' });

  await auth.photo.write(Buffer.from(encoded, 'base64'));

  return json(200, await photoVersion(auth));
};

const readPhoto = async (auth: ProfileAuthentication) => {
  const photo = await auth.photo.read();

  if (!photo) return json(404, { error: 'No photo yet.' });

  return new Response(photo.bytes, {
    headers: {
      'Content-Type': photo.type,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};

const renameOwner = async (input: Record<string, unknown>, auth: ProfileAuthentication) => {
  const parsed = RenameOwnerSchema.safeParse(input);

  if (!parsed.success) return json(400, { error: 'Provide a name.' });

  return json(200, { owner: await auth.rename(parsed.data.name) });
};

const handleSetPassword = async (request: Request, auth: ProfileAuthentication) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to manage owner authentication.' });
  }

  return setPassword(request, await readBody(request), auth);
};

const handleChangePassword = async (
  request: Request,
  auth: ProfileAuthentication,
  closeStreams: () => void,
  attempts: Attempts,
  address: string,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to manage owner authentication.' });
  }

  const change = ChangePasswordSchema.safeParse(await readBody(request));

  if (!change.success) {
    return json(400, {
      error: `Provide your current password and a new password of ${PASSWORD_LENGTH}.`,
    });
  }

  const key = passwordAttempt(address);

  if (!attempts.take(key)) return tooManyAttempts();

  await auth.changePassword(request.headers, change.data.currentPassword, change.data.newPassword);

  attempts.forget(key);
  closeStreams();

  return json(200, { ok: true });
};

const handleRevokeLocalTrust = async (
  request: Request,
  auth: ProfileAuthentication,
  closeStreams: () => void,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to manage owner authentication.' });
  }

  if (!z.validate(NoInputSchema, await readBody(request))) {
    return json(400, { error: 'Local trust revocation takes no input.' });
  }

  try {
    await auth.revokeLocalTrust(request.headers);
  } finally {
    closeStreams();
  }

  return json(200, { ok: true });
};

type PublicOrigins = () => Promise<string[]>;

type AuthRouteContext = {
  auth: ProfileAuthentication;
  authenticated: (request: Request) => Promise<boolean>;
  closeStreams: () => void;
  signedOut?: () => void;
  publicOrigins?: PublicOrigins;
  attempts: Attempts;
};

const resolveTrustedOrigins = async (authOrigin: string, publicOrigins?: PublicOrigins) => {
  const extras = (await publicOrigins?.()) ?? [];

  return [...new Set([...extras, authOrigin])];
};

const resolvePasskeyOrigins = async (authOrigin: string, publicOrigins?: PublicOrigins) =>
  (await resolveTrustedOrigins(authOrigin, publicOrigins)).filter(isPasskeyOriginSupported);

const resolvePrimaryOrigin = async (authOrigin: string, publicOrigins?: PublicOrigins) =>
  (await resolveTrustedOrigins(authOrigin, publicOrigins))[0] ?? authOrigin;

const readAuthMethods = async ({ auth, publicOrigins }: AuthRouteContext, request: Request) => {
  const page = new URL(request.url).searchParams.get('origin');
  const trusted = await resolveTrustedOrigins(auth.origin, publicOrigins);
  const passkeyOrigins = trusted.filter(isPasskeyOriginSupported);

  return json(
    200,
    await auth.methods({
      passkey: page
        ? passkeyOrigins.includes(page)
        : phonePasskeyOrigin(passkeyOrigins) !== undefined,
      oidc: !page || page === trusted[0],
    }),
  );
};

const signIn = async ({ auth, attempts }: AuthRouteContext, request: Request, address: string) => {
  const key = `sign-in:${address}`;

  if (!attempts.take(key)) return tooManyAttempts();

  const input = SignInSchema.safeParse(await readBody(request));

  if (!input.success) return json(400, { error: 'Provide a username and password.' });

  const response = await signInResponse(
    await auth.signIn(request.headers, input.data, request.signal),
    auth,
  );

  if (response.ok) attempts.forget(key);

  return response;
};

const signOut = async (
  { auth, authenticated, closeStreams, signedOut }: AuthRouteContext,
  request: Request,
) => {
  const input = await readBody(request);

  if (!z.validate(NoInputSchema, input)) return json(400, { error: 'Sign out takes no input.' });

  const signedIn = await authenticated(request);
  const response = await auth.signOut(request.headers, request.signal);

  if (signedIn) {
    closeStreams();
    signedOut?.();
  }

  if (response.status >= 500) {
    logger.error('Sign-out answered {status}.', { status: response.status });

    return json(500, { error: 'Authentication is temporarily unavailable. Try again shortly.' });
  }

  const headers = copySetCookies(response);

  // oxlint-disable-next-line visor/comments
  // Pictures are served immutable for a year, so signing out drops them from the browser cache.
  if (response.ok) headers.set('Clear-Site-Data', '"cache"');

  return json(
    response.ok ? 200 : 401,
    response.ok ? { ok: true } : { error: 'Sign out failed.' },
    headers,
  );
};

const createProfileRoutes = (auth: ProfileAuthentication) => {
  const profileGate = createMiddleware<PublicEnv>(async (c, next) => {
    const signedIn = await auth.session(c.req.raw.headers, c.req.raw.signal);

    if (signedIn === null) return json(401, { error: 'Sign in to manage your profile.' });

    await next();
  });

  return new Hono<PublicEnv>()
    .all('/api/profile', profileGate)
    .all('/api/profile/photo', profileGate)
    .post('/api/profile', async (c) => renameOwner(await readBody(c.req.raw), auth))
    .get('/api/profile/photo', () => readPhoto(auth))
    .put('/api/profile/photo', async (c) => savePhoto(await readBody(c.req.raw, 1_400_000), auth))
    .delete('/api/profile/photo', async (c) => {
      await auth.photo.remove();

      return c.json({ ok: true });
    });
};

const readAuthMetadata = async (
  { auth, authenticated, publicOrigins }: AuthRouteContext,
  request: Request,
) => {
  if (!(await authenticated(request))) {
    return json(401, { error: 'Sign in to view owner authentication.' });
  }

  const [meta, trustedOrigins] = await Promise.all([
    auth.metadata(request.headers),
    resolveTrustedOrigins(auth.origin, publicOrigins),
  ]);

  const passkeyOrigins = trustedOrigins.filter(isPasskeyOriginSupported);
  const publicOrigin = trustedOrigins[0] ?? auth.origin;

  return json(200, {
    ...meta,
    passkeysAvailable: passkeyOrigins.length > 0,
    passkeyOrigins,
    publicOrigin,
  });
};

const oidcRoute = ({ auth, attempts, publicOrigins }: AuthRouteContext) => ({
  auth,
  attempts,
  origin: () => resolvePrimaryOrigin(auth.origin, publicOrigins),
});

const createAuthApp = (context: AuthRouteContext) => {
  const { auth, closeStreams, attempts } = context;

  const endpointNotFound = () => json(404, { error: 'Endpoint not found.' });

  return new Hono<PublicEnv>()
    .onError(failure)
    .get(AUTH_ENDPOINTS.authMethods, (c) => readAuthMethods(context, c.req.raw))
    .get('/api/auth/metadata', (c) => readAuthMetadata(context, c.req.raw))
    .post('/api/auth/password', (c) => handleSetPassword(c.req.raw, auth))
    .post('/api/auth/password/change', (c) =>
      handleChangePassword(c.req.raw, auth, closeStreams, attempts, c.env.address),
    )
    .post('/api/auth/local-trust/revoke', (c) =>
      handleRevokeLocalTrust(c.req.raw, auth, closeStreams),
    )
    .route('/', createProfileRoutes(auth))
    .get('/api/session', async (c) => {
      const session = await auth.session(c.req.raw.headers, c.req.raw.signal);

      return c.json({
        authenticated: Boolean(session),
        requiresAuth: true,
        owner: session?.owner ?? null,
        ...(session ? await photoVersion(auth) : {}),
        api: SERVER_API_LEVEL,
      });
    })
    .post(AUTH_ENDPOINTS.signIn, (c) => signIn(context, c.req.raw, c.env.address))
    .post('/api/auth/sign-out', (c) => signOut(context, c.req.raw))
    .get(LINKED_SIGN_IN_PATH, (c) => handleLinkedSignIn(c.req.raw, auth))
    .route('/', createTwoFactorRoutes(auth, closeStreams, attempts))
    .route(
      '/',
      createPasskeyRoutes(
        {
          auth,
          attempts,
          origins: () => resolvePasskeyOrigins(auth.origin, context.publicOrigins),
        },
        closeStreams,
      ),
    )
    .route('/', createOidcRoutes(oidcRoute(context), closeStreams))
    .all('/api/auth/', endpointNotFound)
    .all('/api/auth/:rest{.+}', endpointNotFound);
};

export const createAuthRoutes = (
  auth: ProfileAuthentication,
  authenticated: (request: Request) => Promise<boolean>,
  closeStreams: () => void,
  signedOut?: () => void,
  publicOrigins?: PublicOrigins,
) => {
  const context: AuthRouteContext = {
    auth,
    authenticated,
    closeStreams,
    ...(signedOut ? { signedOut } : {}),
    ...(publicOrigins ? { publicOrigins } : {}),
    attempts: createAttempts(),
  };

  const app = createAuthApp(context);

  const crossSiteApp = createOidcCrossSiteRoutes(oidcRoute(context));

  return {
    app,
    crossSiteApp,
    confirmPassword: (password: string, address: string, signal?: AbortSignal) =>
      confirmPassword(auth, context.attempts, address, password, signal),
    clearAttempts: context.attempts.clear,
  };
};

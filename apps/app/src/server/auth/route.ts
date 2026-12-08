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
import * as z from 'zod';

import { failure, jsonBody } from '~/lib/http/middleware.server';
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
import { photoVersion, signedInOwner, signedInSession } from './signed-in-session';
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
  { password }: z.output<typeof SetPasswordSchema>,
  auth: ProfileAuthentication,
) => {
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

  await auth.setPassword(request.headers, password);

  return json(200, { ok: true });
};

const PHOTO_ERROR = 'Use a PNG, JPEG or WebP photo.';

const savePhoto = async (
  { photo }: z.output<typeof PhotoInputSchema>,
  auth: ProfileAuthentication,
) => {
  const encoded = PHOTO_URL.exec(photo)?.[1];

  if (!encoded) return json(400, { error: PHOTO_ERROR });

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

const handleChangePassword = async (
  request: Request,
  { currentPassword, newPassword }: z.output<typeof ChangePasswordSchema>,
  { auth, closeStreams, attempts }: AuthRouteContext,
  address: string,
) => {
  const key = passwordAttempt(address);

  if (!attempts.take(key)) return tooManyAttempts();

  await auth.changePassword(request.headers, currentPassword, newPassword);

  attempts.forget(key);
  closeStreams();

  return json(200, { ok: true });
};

const handleRevokeLocalTrust = async (
  request: Request,
  { auth, closeStreams }: AuthRouteContext,
) => {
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
  const profileGate = signedInOwner(auth, 'Sign in to manage your profile.');

  return new Hono<PublicEnv>()
    .all('/api/profile', profileGate)
    .all('/api/profile/photo', profileGate)
    .post('/api/profile', jsonBody(RenameOwnerSchema, { message: 'Provide a name.' }), async (c) =>
      json(200, { owner: await auth.rename(c.req.valid('json').name) }),
    )
    .get('/api/profile/photo', () => readPhoto(auth))
    .put(
      '/api/profile/photo',
      jsonBody(PhotoInputSchema, { message: PHOTO_ERROR, limit: 1_400_000 }),
      (c) => savePhoto(c.req.valid('json'), auth),
    )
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
  const ownerGate = signedInOwner(auth, 'Sign in to manage owner authentication.');

  const endpointNotFound = () => json(404, { error: 'Endpoint not found.' });

  return new Hono<PublicEnv>()
    .onError(failure)
    .get(AUTH_ENDPOINTS.authMethods, (c) => readAuthMethods(context, c.req.raw))
    .get('/api/auth/metadata', (c) => readAuthMetadata(context, c.req.raw))
    .post(
      '/api/auth/password',
      ownerGate,
      jsonBody(SetPasswordSchema, { message: `Use a password of ${PASSWORD_LENGTH}.` }),
      (c) => setPassword(c.req.raw, c.req.valid('json'), auth),
    )
    .post(
      '/api/auth/password/change',
      ownerGate,
      jsonBody(ChangePasswordSchema, {
        message: `Provide your current password and a new password of ${PASSWORD_LENGTH}.`,
      }),
      (c) => handleChangePassword(c.req.raw, c.req.valid('json'), context, c.env.address),
    )
    .post(
      '/api/auth/local-trust/revoke',
      ownerGate,
      jsonBody(NoInputSchema, { message: 'Local trust revocation takes no input.' }),
      (c) => handleRevokeLocalTrust(c.req.raw, context),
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
    .post(
      '/api/auth/sign-out',
      jsonBody(NoInputSchema, { message: 'Sign out takes no input.' }),
      (c) => signOut(context, c.req.raw),
    )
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

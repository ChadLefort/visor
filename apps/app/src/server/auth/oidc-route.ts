import {
  AUTH_ENDPOINTS,
  MOBILE_SIGN_IN_ERROR_CODES,
  MobileRedeemSchema,
  NoInputSchema,
  OIDC_CALLBACK_PATH,
  OidcLinkStartSchema,
  OidcSaveSchema,
  OidcStartSchema,
  PkceCodeChallengeSchema,
} from '@visor/shared/auth/auth';
import { MICROSOFT_TENANT_ISSUER_ERROR } from '@visor/shared/auth/oidc';
import { isSafeNext } from '@visor/shared/link/link';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { json, readBody } from '~/lib/http/response.server';

import { tooManyAttempts } from './attempts';
import type { Attempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import { mobileCallback, redirectResponse } from './mobile-sign-in';
import { confirmPassword } from './password-confirmation';
import type { ProfileAuthentication } from './service';
import { signedInSession } from './signed-in-session';

const OIDC_FIELD_LABELS: Record<string, string> = {
  preset: 'Identity provider',
  displayName: 'Display name',
  issuerUrl: 'Issuer URL',
  clientId: 'Client ID',
  clientSecret: 'Client secret',
  scopes: 'Scopes',
  password: 'Current password',
};

const safeReturnPath = (path: string | undefined) =>
  path && isSafeNext(path) && !path.startsWith('/api/') ? path : '/';

const formatOidcIssue = (issue: { path: readonly PropertyKey[]; message: string }) => {
  const key = typeof issue.path[0] === 'string' ? issue.path[0] : '';
  const label = OIDC_FIELD_LABELS[key];

  if (issue.message === MICROSOFT_TENANT_ISSUER_ERROR || !label) return issue.message;

  return issue.message.toLowerCase().includes(label.toLowerCase())
    ? issue.message
    : `${label}: ${issue.message}`;
};

const RedirectSchema = z.object({ url: z.string().check(z.minLength(1)) });

const extractRedirectUrl = async (response: Response) => {
  try {
    return RedirectSchema.safeParse(await response.json()).data?.url ?? null;
  } catch {
    return null;
  }
};

const redirectUrlJsonResponse = async (response: Response | null) => {
  if (!response || !response.ok) {
    return json(502, { error: 'Could not contact the configured identity provider.' });
  }

  const url = await extractRedirectUrl(response);

  if (!url) return json(502, { error: 'Identity provider did not return an authorization URL.' });

  return json(200, { url }, copySetCookies(response));
};

type ResolveOidcOrigin = () => Promise<string>;

type OidcRoute = {
  auth: ProfileAuthentication;
  attempts: Attempts;
  origin: ResolveOidcOrigin;
};

// Each start saves a state row before anyone has signed in, so an address gets only so many.
const startAttempt = (address: string) => `sso-start:${address}`;

const handleStartLink = async (
  request: Request,
  { auth, attempts, origin }: OidcRoute,
  address: string,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to link single sign-on.' });
  }

  const parsed = OidcLinkStartSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Provide your current password.' });

  const refused = await confirmPassword(
    auth,
    attempts,
    address,
    parsed.data.password,
    request.signal,
  );

  if (refused) return refused;

  const status = await auth.oidc.status(request.signal);

  if (!status.configured) {
    return json(400, { error: 'Save your SSO provider settings before linking your account.' });
  }

  if (status.linked) {
    return json(409, { error: 'Unlink your SSO account before linking another.' });
  }

  const publicOrigin = await origin();

  return redirectUrlJsonResponse(
    await auth.oidc.startLink(
      request.headers,
      {
        callbackURL: `${publicOrigin}/settings/account?oidc=linked`,
        errorCallbackURL: `${publicOrigin}/settings/account?oidc=error`,
      },
      publicOrigin,
    ),
  );
};

const handleStartSignIn = async (
  request: Request,
  { auth, attempts, origin }: OidcRoute,
  address: string,
) => {
  const parsed = OidcStartSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Invalid single sign-on request.' });

  if (!attempts.take(startAttempt(address))) return tooManyAttempts();

  const status = await auth.oidc.status(request.signal);

  if (!status.configured || !status.enabled || !status.linked) {
    return json(400, { error: 'Single sign-on is not enabled.' });
  }

  const returnPath = safeReturnPath(parsed.data.returnPath);
  const publicOrigin = await origin();

  const response = await auth.oidc.startSignIn(
    request.headers,
    {
      callbackURL: `${publicOrigin}${returnPath}`,
      errorCallbackURL: `${publicOrigin}/?oidc=error`,
      rememberMe: parsed.data.rememberMe ?? true,
    },
    publicOrigin,
  );

  return redirectUrlJsonResponse(response);
};

const handleMobileRedeem = async (request: Request, auth: ProfileAuthentication) => {
  const parsed = MobileRedeemSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Provide a valid sign-in claim and verifier.' });

  const response = await auth.redeemMobileClaim(
    parsed.data.claim,
    parsed.data.codeVerifier,
    request.signal,
  );

  if (!response.ok) return json(401, { error: 'Invalid or expired sign-in claim.' });

  return json(200, await signedInSession(auth), copySetCookies(response));
};

const handleSaveConfig = async (
  request: Request,
  { auth, attempts }: OidcRoute,
  closeStreams: () => void,
  address: string,
) => {
  if (!(await auth.session(request.headers, request.signal))) {
    return json(401, { error: 'Sign in to configure single sign-on.' });
  }

  const parsed = OidcSaveSchema.safeParse(await readBody(request));

  if (!parsed.success) {
    const messages = [...new Set(parsed.error.issues.map(formatOidcIssue).filter(Boolean))];

    return json(400, {
      error: messages.join(' ') || 'Provide valid SSO provider settings.',
    });
  }

  const { password, ...config } = parsed.data;
  const refused = await confirmPassword(auth, attempts, address, password, request.signal);

  if (refused) return refused;

  const status = await auth.oidc.save(config, request.signal);

  if (!status.enabled) closeStreams();

  return json(200, status);
};

export const createOidcRoutes = (route: OidcRoute, closeStreams: () => void) => {
  const { auth } = route;

  return new Hono<PublicEnv>()
    .put('/api/auth/oidc', (c) => handleSaveConfig(c.req.raw, route, closeStreams, c.env.address))
    .delete('/api/auth/oidc', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal))) {
        return json(401, { error: 'Sign in to remove single sign-on.' });
      }

      const status = await auth.oidc.remove(c.req.raw.signal);

      closeStreams();

      return c.json(status);
    })
    .post('/api/auth/oidc/link/start', (c) => handleStartLink(c.req.raw, route, c.env.address))
    .post('/api/auth/oidc/unlink', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal))) {
        return json(401, { error: 'Sign in to unlink single sign-on.' });
      }

      const parsed = NoInputSchema.safeParse(await readBody(c.req.raw));

      if (!parsed.success) return json(400, { error: 'Unlinking takes no input.' });

      const status = await auth.oidc.unlink(c.req.raw.signal);

      closeStreams();

      return c.json(status);
    })
    .post('/api/auth/oidc/start', (c) => handleStartSignIn(c.req.raw, route, c.env.address))
    .post(AUTH_ENDPOINTS.mobileRedeem, (c) => handleMobileRedeem(c.req.raw, auth));
};

// The identity provider sends the browser back to one origin, and the state cookie has to be set
// there. Visor cannot see which origin a phone reached it by, so the first request always moves
// to that origin, marked so the second starts the flow.
const AT_CALLBACK_ORIGIN = 'at';

const handleMobileStart = async (
  request: Request,
  { auth, attempts, origin }: OidcRoute,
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

  const status = await auth.oidc.status(request.signal);

  if (!status.configured || !status.enabled || !status.linked) {
    return mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.oidcUnavailable });
  }

  const publicOrigin = await origin();

  if (!search.has(AT_CALLBACK_ORIGIN)) {
    search.set(AT_CALLBACK_ORIGIN, '1');

    return redirectResponse(
      `${publicOrigin}${AUTH_ENDPOINTS.oidcMobileStart}?${search}`,
      undefined,
      302,
    );
  }

  if (!attempts.take(startAttempt(address))) return tooManyAttempts();

  const response = await auth.oidc.startSignIn(
    request.headers,
    {
      callbackURL: `${publicOrigin}/`,
      errorCallbackURL: `${publicOrigin}/?oidc=error`,
      rememberMe: true,
      mobileCodeChallenge: codeChallenge,
    },
    publicOrigin,
  );

  const url = response?.ok ? await extractRedirectUrl(response) : null;

  if (!response || !url) {
    return mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.providerUnavailable });
  }

  return redirectResponse(url, copySetCookies(response), 302);
};

/**
 * Cross-site OIDC routes mounted before the foreign-origin check because IdP redirects arrive with
 * `sec-fetch-site: cross-site`.
 */
export const createOidcCrossSiteRoutes = (route: OidcRoute) =>
  new Hono<PublicEnv>()
    .get(OIDC_CALLBACK_PATH, async (c) => {
      const publicOrigin = await route.origin();
      const response = await route.auth.oidc.handleCallback(c.req.raw, publicOrigin);

      if (!response) return redirectResponse(`${publicOrigin}/?oidc=error`);

      return response;
    })
    .get(AUTH_ENDPOINTS.oidcMobileStart, (c) => handleMobileStart(c.req.raw, route, c.env.address));

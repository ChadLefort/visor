import {
  AUTH_ENDPOINTS,
  MOBILE_CALLBACK_SCHEME,
  MOBILE_OIDC_ERROR_CODES,
  MobileRedeemSchema,
  NoInputSchema,
  OIDC_CALLBACK_PATH,
  OidcStartSchema,
  PkceCodeChallengeSchema,
} from '@visor/shared/auth';
import { isSafeNext } from '@visor/shared/link';
import { MICROSOFT_TENANT_ISSUER_ERROR, OidcConfigInputSchema } from '@visor/shared/oidc';
import { Hono } from 'hono';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { json, readBody } from '@/lib/http/response.server';

import { copySetCookies } from './cookie-utils';
import { redirectResponse } from './oidc-engine';
import type { ProfileAuthentication } from './service';

const OIDC_FIELD_LABELS: Record<string, string> = {
  preset: 'Identity provider',
  displayName: 'Display name',
  issuerUrl: 'Issuer URL',
  clientId: 'Client ID',
  clientSecret: 'Client secret',
  scopes: 'Scopes',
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

const extractRedirectUrl = async (response: Response) => {
  try {
    const payload = (await response.json()) as { url?: unknown };

    return typeof payload.url === 'string' && payload.url.length > 0 ? payload.url : null;
  } catch {
    return null;
  }
};

const redirectUrlJsonResponse = async (response: Response | null) => {
  if (!response || !response.ok)
    return json(502, { error: 'Could not contact the configured identity provider.' });

  const url = await extractRedirectUrl(response);

  if (!url) return json(502, { error: 'Identity provider did not return an authorization URL.' });

  return json(200, { url }, copySetCookies(response));
};

type ResolveOidcOrigin = () => Promise<string>;

const handleStartLink = async (
  request: Request,
  auth: ProfileAuthentication,
  origin: ResolveOidcOrigin,
) => {
  if (!(await auth.session(request.headers, request.signal)))
    return json(401, { error: 'Sign in to link single sign-on.' });

  const status = await auth.oidc.status(request.signal);

  if (!status.configured)
    return json(400, { error: 'Save your SSO provider settings before linking your account.' });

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
  auth: ProfileAuthentication,
  origin: ResolveOidcOrigin,
) => {
  const parsed = OidcStartSchema.safeParse(await readBody(request));

  if (!parsed.success) return json(400, { error: 'Invalid single sign-on request.' });

  const status = await auth.oidc.status(request.signal);

  if (!status.configured || !status.enabled || !status.linked)
    return json(400, { error: 'Single sign-on is not enabled.' });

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

  return json(
    200,
    { authenticated: true, requiresAuth: true, owner: auth.owner },
    copySetCookies(response),
  );
};

const handleSaveConfig = async (
  request: Request,
  auth: ProfileAuthentication,
  closeStreams: () => void,
) => {
  if (!(await auth.session(request.headers, request.signal)))
    return json(401, { error: 'Sign in to configure single sign-on.' });

  const parsed = OidcConfigInputSchema.safeParse(await readBody(request));

  if (!parsed.success) {
    const messages = [...new Set(parsed.error.issues.map(formatOidcIssue).filter(Boolean))];

    return json(400, {
      error: messages.join(' ') || 'Provide valid SSO provider settings.',
    });
  }

  const status = await auth.oidc.save(parsed.data, request.signal);

  if (!status.enabled) closeStreams();

  return json(200, status);
};

export const createOidcRoutes = (
  auth: ProfileAuthentication,
  closeStreams: () => void,
  origin: ResolveOidcOrigin = async () => auth.origin,
) =>
  new Hono<PublicEnv>()
    .put('/api/auth/oidc', (c) => handleSaveConfig(c.req.raw, auth, closeStreams))
    .delete('/api/auth/oidc', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal)))
        return json(401, { error: 'Sign in to remove single sign-on.' });

      const status = await auth.oidc.remove(c.req.raw.signal);

      closeStreams();

      return c.json(status);
    })
    .post('/api/auth/oidc/link/start', (c) => handleStartLink(c.req.raw, auth, origin))
    .post('/api/auth/oidc/unlink', async (c) => {
      if (!(await auth.session(c.req.raw.headers, c.req.raw.signal)))
        return json(401, { error: 'Sign in to unlink single sign-on.' });

      const parsed = NoInputSchema.safeParse(await readBody(c.req.raw));

      if (!parsed.success) return json(400, { error: 'Unlinking takes no input.' });

      const status = await auth.oidc.unlink(c.req.raw.signal);

      closeStreams();

      return c.json(status);
    })
    .post('/api/auth/oidc/start', (c) => handleStartSignIn(c.req.raw, auth, origin))
    .post(AUTH_ENDPOINTS.mobileRedeem, (c) => handleMobileRedeem(c.req.raw, auth));

/**
 * Cross-site OIDC routes mounted before the foreign-origin check because IdP redirects arrive with
 * `sec-fetch-site: cross-site`.
 */
export const createOidcCrossSiteRoutes = (
  auth: ProfileAuthentication,
  origin: ResolveOidcOrigin = async () => auth.origin,
) =>
  new Hono<PublicEnv>()
    .get(OIDC_CALLBACK_PATH, async (c) => {
      const publicOrigin = await origin();
      const response = await auth.oidc.handleCallback(c.req.raw, publicOrigin);

      if (!response) return redirectResponse(`${publicOrigin}/?oidc=error`);

      return response;
    })
    .get(AUTH_ENDPOINTS.oidcMobileStart, async (c) => {
      const requestUrl = new URL(c.req.raw.url);
      const codeChallenge = requestUrl.searchParams.get('code_challenge') ?? '';
      const codeChallengeMethod = requestUrl.searchParams.get('code_challenge_method');

      if (
        codeChallengeMethod !== 'S256' ||
        !PkceCodeChallengeSchema.safeParse(codeChallenge).success
      ) {
        return redirectResponse(
          `${MOBILE_CALLBACK_SCHEME}?error=${MOBILE_OIDC_ERROR_CODES.invalidRequest}`,
        );
      }

      const status = await auth.oidc.status(c.req.raw.signal);

      if (!status.configured || !status.enabled || !status.linked) {
        return redirectResponse(
          `${MOBILE_CALLBACK_SCHEME}?error=${MOBILE_OIDC_ERROR_CODES.oidcUnavailable}`,
        );
      }

      const publicOrigin = await origin();

      const response = await auth.oidc.startSignIn(
        c.req.raw.headers,
        {
          callbackURL: `${publicOrigin}/`,
          errorCallbackURL: `${publicOrigin}/?oidc=error`,
          rememberMe: true,
          mobileCodeChallenge: codeChallenge,
        },
        publicOrigin,
      );

      if (!response || !response.ok) {
        return redirectResponse(
          `${MOBILE_CALLBACK_SCHEME}?error=${MOBILE_OIDC_ERROR_CODES.providerUnavailable}`,
        );
      }

      const url = await extractRedirectUrl(response);

      if (!url) {
        return redirectResponse(
          `${MOBILE_CALLBACK_SCHEME}?error=${MOBILE_OIDC_ERROR_CODES.providerUnavailable}`,
        );
      }

      return redirectResponse(url, copySetCookies(response), 302);
    });

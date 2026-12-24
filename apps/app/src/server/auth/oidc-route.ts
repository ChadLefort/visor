import {
  AUTH_ENDPOINTS,
  MOBILE_SIGN_IN_ERROR_CODES,
  MOBILE_SIGN_IN_PAGE,
  MobileRedeemSchema,
  NoInputSchema,
  OIDC_CALLBACK_PATH,
  OidcLinkStartSchema,
  OidcMobileApproveSchema,
  oidcReturnUrl,
  OidcSaveSchema,
  OidcStartSchema,
} from '@visor/shared/auth/auth';
import { MOBILE_LOOPBACK_CALLBACK } from '@visor/shared/auth/mobile-callback';
import { MICROSOFT_TENANT_ISSUER_ERROR } from '@visor/shared/auth/oidc';
import { isSafeNext } from '@visor/shared/link/link';
import { isLoopbackHost } from '@visor/shared/network';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { jsonBody } from '~/lib/http/middleware.server';
import type { PublicEnv } from '~/lib/http/middleware.server';
import { json, readBody } from '~/lib/http/response.server';
import type { RateLimit } from '~/server/runtime/rate-limit';

import { tooManyAttempts } from './attempts';
import { copySetCookies } from './cookie-utils';
import { mobileCallback, parseMobileStartRequest, redirectResponse } from './mobile-sign-in';
import { confirmPassword } from './password-confirmation';
import type { ProfileAuthentication } from './service';
import { signedInOwner, signedInSession } from './signed-in-session';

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
  attempts: RateLimit;
  origin: ResolveOidcOrigin;
};

// Each start saves a state row before anyone has signed in, so an address gets only so many.
const startAttempt = (address: string) => `sso-start:${address}`;

const handleStartLink = async (
  request: Request,
  { auth, attempts, origin }: OidcRoute,
  address: string,
  password: string,
) => {
  const refused = await confirmPassword(auth, attempts, address, password, request.signal);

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
        callbackURL: oidcReturnUrl(publicOrigin, 'link', 'linked'),
        errorCallbackURL: oidcReturnUrl(publicOrigin, 'link', 'error'),
      },
      publicOrigin,
    ),
  );
};

type SignInFlow = { rememberMe: boolean; mobileCodeChallenge?: string; mobileCallback?: string };

const startSignInFlow = async (
  request: Request,
  { auth, attempts, origin }: OidcRoute,
  address: string,
  returnPath: string,
  flow: SignInFlow,
) => {
  if (!attempts.take(startAttempt(address))) return tooManyAttempts();

  const status = await auth.oidc.status(request.signal);

  if (!status.configured || !status.enabled || !status.linked) {
    return json(400, { error: 'Single sign-on is not enabled.' });
  }

  const publicOrigin = await origin();

  const response = await auth.oidc.startSignIn(
    request.headers,
    {
      callbackURL: `${publicOrigin}${returnPath}`,
      errorCallbackURL: oidcReturnUrl(publicOrigin, 'signIn', 'error'),
      ...flow,
    },
    publicOrigin,
  );

  return redirectUrlJsonResponse(response);
};

const handleStartSignIn = (
  request: Request,
  route: OidcRoute,
  address: string,
  input: z.output<typeof OidcStartSchema>,
) =>
  startSignInFlow(request, route, address, safeReturnPath(input.returnPath), {
    rememberMe: input.rememberMe ?? true,
  });

const LOOPBACK_SSO_ORIGIN_ERROR =
  'Loopback SSO sign-in is not allowed on a loopback Visor origin. Open Visor at its LAN or HTTPS address to sign in with SSO.';

const isLoopbackOrigin = (publicOrigin: string) => {
  try {
    return isLoopbackHost(new URL(publicOrigin).hostname);
  } catch {
    return false;
  }
};

// oxlint-disable-next-line visor/comments -- RFC 8252 8.6: any local program can listen on a loopback port
// A local program can call this itself, but the provider's answer turns into a claim only in the
// browser holding the state cookie this sets, so the owner's press on the sign-in page decides.
// Loopback public origins are refused because cookies ignore ports and lack __Secure- on HTTP.
const handleMobileApprove = async (
  request: Request,
  route: OidcRoute,
  address: string,
  { codeChallenge, callback }: z.output<typeof OidcMobileApproveSchema>,
) => {
  if (isLoopbackOrigin(await route.origin())) {
    return json(400, { error: LOOPBACK_SSO_ORIGIN_ERROR });
  }

  return startSignInFlow(request, route, address, '/', {
    rememberMe: true,
    mobileCodeChallenge: codeChallenge,
    mobileCallback: callback,
  });
};

const handleMobileRedeem = async (
  request: Request,
  auth: ProfileAuthentication,
  { claim, codeVerifier }: z.output<typeof MobileRedeemSchema>,
) => {
  const response = await auth.redeemMobileClaim(
    request.headers,
    claim,
    codeVerifier,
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
    .put(AUTH_ENDPOINTS.oidc, signedInOwner(auth, 'Sign in to configure single sign-on.'), (c) =>
      handleSaveConfig(c.req.raw, route, closeStreams, c.env.address),
    )
    .delete(
      AUTH_ENDPOINTS.oidc,
      signedInOwner(auth, 'Sign in to remove single sign-on.'),
      async (c) => {
        const status = await auth.oidc.remove(c.req.raw.signal);

        closeStreams();

        return c.json(status);
      },
    )
    .post(
      AUTH_ENDPOINTS.oidcLinkStart,
      signedInOwner(auth, 'Sign in to link single sign-on.'),
      jsonBody(OidcLinkStartSchema, { message: 'Provide your current password.' }),
      (c) => handleStartLink(c.req.raw, route, c.env.address, c.req.valid('json').password),
    )
    .post(
      AUTH_ENDPOINTS.oidcUnlink,
      signedInOwner(auth, 'Sign in to unlink single sign-on.'),
      jsonBody(NoInputSchema, { message: 'Unlinking takes no input.' }),
      async (c) => {
        const status = await auth.oidc.unlink(c.req.raw.signal);

        closeStreams();

        return c.json(status);
      },
    )
    .post(
      AUTH_ENDPOINTS.oidcStart,
      jsonBody(OidcStartSchema, { message: 'Invalid single sign-on request.' }),
      (c) => handleStartSignIn(c.req.raw, route, c.env.address, c.req.valid('json')),
    )
    .post(
      AUTH_ENDPOINTS.oidcMobileApprove,
      jsonBody(OidcMobileApproveSchema, { message: 'Invalid single sign-on request.' }),
      (c) => handleMobileApprove(c.req.raw, route, c.env.address, c.req.valid('json')),
    )
    .post(
      AUTH_ENDPOINTS.mobileRedeem,
      jsonBody(MobileRedeemSchema, { message: 'Provide a valid sign-in claim and verifier.' }),
      (c) => handleMobileRedeem(c.req.raw, auth, c.req.valid('json')),
    );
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
  const parsed = parseMobileStartRequest(search);

  if (!parsed.ok) return parsed.response;

  const { codeChallenge, callback } = parsed;
  const publicOrigin = await origin();

  if (callback && isLoopbackOrigin(publicOrigin)) {
    return json(400, { error: LOOPBACK_SSO_ORIGIN_ERROR });
  }

  const status = await auth.oidc.status(request.signal);

  if (!status.configured || !status.enabled || !status.linked) {
    return mobileCallback({ error: MOBILE_SIGN_IN_ERROR_CODES.oidcUnavailable }, callback);
  }

  if (callback) {
    const page = new URLSearchParams({
      code_challenge: codeChallenge,
      [MOBILE_LOOPBACK_CALLBACK.param]: callback,
      method: 'oidc',
    });

    return redirectResponse(`${publicOrigin}${MOBILE_SIGN_IN_PAGE}?${page}`, undefined, 302);
  }

  if (!search.has(AT_CALLBACK_ORIGIN)) {
    const next = new URLSearchParams({
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      [AT_CALLBACK_ORIGIN]: '1',
    });

    return redirectResponse(
      `${publicOrigin}${AUTH_ENDPOINTS.oidcMobileStart}?${next}`,
      undefined,
      302,
    );
  }

  if (!attempts.take(startAttempt(address))) return tooManyAttempts();

  const response = await auth.oidc.startSignIn(
    request.headers,
    {
      callbackURL: `${publicOrigin}/`,
      errorCallbackURL: oidcReturnUrl(publicOrigin, 'signIn', 'error'),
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

      if (!response) return redirectResponse(oidcReturnUrl(publicOrigin, 'signIn', 'error'));

      return response;
    })
    .get(AUTH_ENDPOINTS.oidcMobileStart, (c) => handleMobileStart(c.req.raw, route, c.env.address));

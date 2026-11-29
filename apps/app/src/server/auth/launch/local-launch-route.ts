import { getLogger } from '@logtape/logtape';

import { readBodyBytes } from '~/lib/http/response.server';

import { atHost, requestOrigin } from '../request-policy';
import type { ProfileAuthentication } from '../service';

const logger = getLogger(['visor', 'auth', 'local-launch']);

export const LOCAL_LAUNCH_PATH = '/api/auth/local-launch';
export const LOCAL_LAUNCH_COMPLETE_PATH = `${LOCAL_LAUNCH_PATH}/complete`;

export const isLocalLaunchPath = (path: string) =>
  path === LOCAL_LAUNCH_PATH || path === LOCAL_LAUNCH_COMPLETE_PATH;

const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

const errorResponse = (status: number) =>
  Response.json({ error: 'Private local launch is not available.' }, { status, headers });

const parseClaim = (text: string, form: boolean) => {
  if (form) {
    const body = new URLSearchParams(text);

    if ([...body.keys()].length !== 1) {
      return null;
    }

    return body.get('claim');
  }

  const body: unknown = JSON.parse(text);

  return body &&
    typeof body === 'object' &&
    Object.keys(body).length === 1 &&
    'claim' in body &&
    typeof body.claim === 'string'
    ? body.claim
    : null;
};

const claimBody = async (request: Request, form: boolean) => {
  try {
    const bytes = await readBodyBytes(request, 1024);

    return parseClaim(new TextDecoder('utf-8', { fatal: true }).decode(bytes), form);
  } catch {
    return null;
  }
};

// A file-form redirect remains cross-site; a new same-origin document navigation sends Strict cookies.
const completeLaunch = (request: Request, url: URL, origin: string) => {
  if (request.method !== 'GET') {
    return errorResponse(405);
  }

  if (
    url.search ||
    url.host !== new URL(origin).host ||
    !atHost(request, origin) ||
    request.headers.get('sec-fetch-mode') !== 'navigate' ||
    request.headers.get('sec-fetch-dest') !== 'document'
  ) {
    return errorResponse(403);
  }

  return new Response(
    '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=/"><title>Visor</title></head><body><a href="/">Open Visor</a></body></html>',
    {
      headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
    },
  );
};

const redeemClaim = async (
  auth: ProfileAuthentication,
  claim: string,
  form: boolean,
  origin: string,
  signal: AbortSignal,
) => {
  try {
    const response = await auth.redeemPrivateClaim(claim, signal);

    if (!response.ok) {
      return errorResponse(response.status >= 500 ? 500 : 401);
    }

    const output = new Headers(headers);

    for (const cookie of response.headers.getSetCookie()) {
      output.append('Set-Cookie', cookie);
    }

    if (form) {
      output.set('Location', `${origin}${LOCAL_LAUNCH_COMPLETE_PATH}`);

      return new Response(null, { status: 303, headers: output });
    }

    return Response.json({ ok: true }, { headers: output });
  } catch (error) {
    logger.error('A local launch sign-in failed: {error}', { error });

    return errorResponse(500);
  }
};

export const handleLocalLaunch = async (
  request: Request,
  auth: ProfileAuthentication,
  origin = auth.origin,
): Promise<Response | undefined> => {
  const url = new URL(request.url);

  if (!isLocalLaunchPath(url.pathname)) {
    return;
  }

  if (origin !== auth.origin) {
    return errorResponse(403);
  }

  if (url.pathname === LOCAL_LAUNCH_COMPLETE_PATH) {
    return completeLaunch(request, url, origin);
  }

  if (request.method !== 'POST') {
    return errorResponse(405);
  }

  if (url.search || url.host !== new URL(origin).host || !atHost(request, origin)) {
    return errorResponse(403);
  }

  const contentType = request.headers.get('content-type')?.split(';')[0]?.trim();
  const form = contentType === 'application/x-www-form-urlencoded';

  if (!form && contentType !== 'application/json') {
    return errorResponse(415);
  }

  const source = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');

  const sameOrigin = requestOrigin(request, origin) === origin;

  if (!sameOrigin && !(source === 'null' && form)) {
    return errorResponse(403);
  }

  if (source === origin && site === 'cross-site') {
    return errorResponse(403);
  }

  const claim = await claimBody(request, form);

  if (!claim || !/^[A-Za-z0-9_-]{64}$/.test(claim)) {
    return errorResponse(401);
  }

  return redeemClaim(auth, claim, form, origin, request.signal);
};

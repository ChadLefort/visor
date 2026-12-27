import { AUTH_ENDPOINTS, OIDC_CALLBACK_PATH } from '@visor/shared/auth/auth';
import { LINKED_SIGN_IN_PATH } from '@visor/shared/link/link';
import { APP_ICON, isApiPath } from '@visor/shared/navigation/web-shell';
import { isLoopbackAddress } from '@visor/shared/network';

import { json } from '~/lib/http/response.server';

// Chromium and WebKitGTK can send a null Origin with same-origin fetch metadata that pages cannot forge.
export const requestOrigin = (request: Request, own: string) => {
  const origin = request.headers.get('origin');

  return origin === 'null' && request.headers.get('sec-fetch-site') === 'same-origin'
    ? own
    : origin;
};

export const isOfflineProbe = (request: Request) =>
  (request.method === 'GET' || request.method === 'HEAD') &&
  request.headers.get('sec-fetch-dest') === 'image' &&
  new URL(request.url).pathname === APP_ICON;

const LOOPBACK_HEADER = 'x-visor-loopback';

declare global {
  // The daemon and the server bundle it loads each have a copy of this module: the API in one writes
  // the mark that the profile's sign-in, opened by the other, reads. The process keeps it for both.
  var __visorLoopbackMark: string | undefined;
}

const LOOPBACK_MARK = (globalThis.__visorLoopbackMark ??= crypto.randomUUID());

export const transportHeaders = (headers: Headers, address: string) => {
  const marked = new Headers(headers);

  marked.delete(LOOPBACK_HEADER);

  if (isLoopbackAddress(address)) marked.set(LOOPBACK_HEADER, LOOPBACK_MARK);

  return marked;
};

export const cameOverNetwork = (headers: Headers) => headers.get(LOOPBACK_HEADER) !== LOOPBACK_MARK;

export const claimHeaders = (request: Headers, claim: Record<string, string>) => {
  const headers = new Headers(claim);
  const mark = request.get(LOOPBACK_HEADER);

  if (mark) headers.set(LOOPBACK_HEADER, mark);

  return headers;
};

export const atHost = (request: Request, origin: string) =>
  request.headers.get('host') === new URL(origin).host;

const rejectUntrustedHost = (request: Request, origin: string) =>
  atHost(request, origin) ? undefined : json(403, { error: 'Unexpected Host. Use PUBLIC_ORIGIN.' });

export const isPageNavigation = (request: Request) => {
  const { pathname } = new URL(request.url);
  const dest = request.headers.get('sec-fetch-dest');
  const site = request.headers.get('sec-fetch-site');

  const page =
    !isApiPath(pathname) ||
    pathname === LINKED_SIGN_IN_PATH ||
    pathname === OIDC_CALLBACK_PATH ||
    pathname === AUTH_ENDPOINTS.oidcMobileStart;

  return (
    (request.method === 'GET' || request.method === 'HEAD') &&
    page &&
    request.headers.get('sec-fetch-mode') === 'navigate' &&
    (dest === 'document' || (dest === 'iframe' && site === 'same-site'))
  );
};

// A request another site's page sent, or one naming an origin other than this one. Ports share a
// site, so a page on another port of this host may open this one's pages but not load from it.
const fromElsewhere = (request: Request, own: string) => {
  const origin = requestOrigin(request, own);
  const site = request.headers.get('sec-fetch-site');

  const elsewhere = site === 'cross-site' || (site === 'same-site' && !isPageNavigation(request));

  return Boolean(origin && origin !== own) || (elsewhere && !isOfflineProbe(request));
};

const crossOrigin = () => json(403, { error: 'Cross-origin requests are not permitted.' });

const rejectForeignOrigin = (request: Request, origin: string) =>
  fromElsewhere(request, origin) ? crossOrigin() : undefined;

const rejectCrossOrigin = (request: Request, origin: string) =>
  fromElsewhere(request, origin) ||
  (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
    requestOrigin(request, origin) !== origin)
    ? crossOrigin()
    : undefined;

export const requestPolicy = {
  host: rejectUntrustedHost,
  foreignOrigin: rejectForeignOrigin,
  crossOrigin: rejectCrossOrigin,
};

export const rejectUntrustedRequest = (
  request: Request,
  config: { origin: string },
): Response | undefined =>
  rejectUntrustedHost(request, config.origin) ?? rejectCrossOrigin(request, config.origin);

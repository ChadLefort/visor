import { AUTH_ENDPOINTS, OIDC_CALLBACK_PATH } from '@visor/shared/auth';
import { LINKED_SIGN_IN_PATH } from '@visor/shared/link';
import { isLoopbackAddress } from '@visor/shared/network';
import { APP_ICON } from '@visor/shared/web-shell';

import { json } from '@/lib/http/response.server';

/** API paths, which the API checks itself, so servers bringing a key can reach it with no Origin. */
export const isApiPath = (path: string) => path.startsWith('/api/');

// Chromium and WebKitGTK can send a null Origin with same-origin fetch metadata that pages cannot forge.
export const requestOrigin = (request: Request, own: string) => {
  const origin = request.headers.get('origin');

  return origin === 'null' && request.headers.get('sec-fetch-site') === 'same-origin'
    ? own
    : origin;
};

// Another instance's offline page loads this public icon to see whether this one answers.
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

// Known only to this process, so no client can send the mark itself.
const LOOPBACK_MARK = (globalThis.__visorLoopbackMark ??= crypto.randomUUID());

/**
 * A request's headers, marked by the API when it came from this machine. The API writes the mark
 * from the transport address, over whatever a client sent, so a session can tell.
 */
export const transportHeaders = (headers: Headers, address: string) => {
  const marked = new Headers(headers);

  marked.delete(LOOPBACK_HEADER);

  if (isLoopbackAddress(address)) marked.set(LOOPBACK_HEADER, LOOPBACK_MARK);

  return marked;
};

/** Headers without the API's mark came from another machine, or from a caller that never asked. */
export const cameOverNetwork = (headers: Headers) => headers.get(LOOPBACK_HEADER) !== LOOPBACK_MARK;

/** Whether the request came to `origin`'s host, by the transport Host, not headers a client forwards. */
export const atHost = (request: Request, origin: string) =>
  request.headers.get('host') === new URL(origin).host;

const rejectUntrustedHost = (request: Request, origin: string) =>
  atHost(request, origin) ? undefined : json(403, { error: 'Unexpected Host. Use PUBLIC_ORIGIN.' });

// Opening a page from a link elsewhere, like a dashboard or another instance, is just a page load.
// Another instance's app may also show this one inside it, but only from the same site, and
// the page's CSP then names which instances. The API is never a page, so it stays same-origin.
export const isPageNavigation = (request: Request) => {
  const { pathname } = new URL(request.url);
  const dest = request.headers.get('sec-fetch-dest');
  const site = request.headers.get('sec-fetch-site');

  // Linked sign-ins and cross-site OIDC redirects arrive as browser navigations on API paths.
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

// Servers bringing a key send no Origin, but another site's page still can't reach their routes.
const rejectForeignOrigin = (request: Request, origin: string) =>
  fromElsewhere(request, origin) ? crossOrigin() : undefined;

const rejectCrossOrigin = (request: Request, origin: string) =>
  fromElsewhere(request, origin) ||
  (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
    requestOrigin(request, origin) !== origin)
    ? crossOrigin()
    : undefined;

/**
 * The API's checks, in the order it runs them: every request's Host, then a foreign page's Origin
 * before the keyed routes, then any other site's or a write naming no Origin past them.
 */
export const requestPolicy = {
  host: rejectUntrustedHost,
  foreignOrigin: rejectForeignOrigin,
  crossOrigin: rejectCrossOrigin,
};

/** Pages and assets; the API runs these same checks itself, around its keyed routes. */
export const rejectUntrustedRequest = (
  request: Request,
  config: { origin: string },
): Response | undefined =>
  rejectUntrustedHost(request, config.origin) ?? rejectCrossOrigin(request, config.origin);

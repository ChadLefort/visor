import { getLogger } from '@logtape/logtape';

import { json } from '@/lib/http/response.server';
import { AUTH_COOKIE_PREFIX } from '@/server/auth/engine';

const logger = getLogger(['visor', 'sites', 'proxy']);

// Hop-by-hop headers, and the length, which the body Bun hands over may no longer match.
const HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
];

const OWN_COOKIE = new RegExp(`^(?:__Secure-|__Host-)?${AUTH_COOKIE_PREFIX}\\.`);

// The site gets its own cookies, never Visor's session.
const siteCookies = (cookie: string) =>
  cookie
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && !OWN_COOKIE.test(part))
    .join('; ');

// Visor's own headers, like the LAN proxy's signed client name, stay with Visor.
const upstreamHeaders = (request: Request, target: string) => {
  const headers = new Headers(request.headers);

  for (const name of [...headers.keys()])
    if (HOP.includes(name) || /^(?:x-visor-|sec-fetch-)/.test(name)) headers.delete(name);

  for (const name of ['host', 'referer', 'accept-encoding']) headers.delete(name);

  const cookie = siteCookies(request.headers.get('cookie') ?? '');

  if (cookie) headers.set('cookie', cookie);
  else headers.delete('cookie');

  if (headers.has('origin')) headers.set('origin', target);

  return headers;
};

// Fetch has already decoded the body, and a cookie for the computer's name would match no site.
const downstreamHeaders = (source: Headers, target: string) => {
  const headers = new Headers(source);

  for (const name of [...HOP, 'content-encoding', 'set-cookie']) headers.delete(name);

  for (const cookie of source.getSetCookie())
    headers.append('set-cookie', cookie.replace(/;\s*domain=[^;]*/gi, ''));

  const location = URL.parse(source.get('location') ?? '', target);

  // The phone shows the site at its own root, so the site's own redirects keep only the path.
  if (location?.origin === target)
    headers.set('location', `${location.pathname}${location.search}${location.hash}`);

  return headers;
};

/** Forwards a request to a site at `target`, its origin, for `path` there. */
export const proxySite = async (request: Request, target: string, path: string) => {
  try {
    const response = await fetch(`${target}${path}${new URL(request.url).search}`, {
      method: request.method,
      headers: upstreamHeaders(request, target),
      body: request.body,
      redirect: 'manual',
      signal: request.signal,
    });

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: downstreamHeaders(response.headers, target),
    });
  } catch (error) {
    if (request.signal.aborted) throw error;

    logger.warn('A site at {target} did not answer: {error}', { target, error });

    return json(502, { error: `${target} didn't answer.` });
  }
};

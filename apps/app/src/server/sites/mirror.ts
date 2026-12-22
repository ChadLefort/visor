import { getLogger } from '@logtape/logtape';
import { FRAME_COOKIE } from '@visor/frame-shared/wire/frame';
import { errorCode } from '@visor/shared/fs-errors';
import { SITE_TICKET_PARAM } from '@visor/shared/sites/sites';
import type { Server, ServerWebSocket } from 'bun';

import { HOP_HEADERS } from '~/lib/http/hop-headers.server';
import { AUTH_COOKIE_PREFIX } from '~/server/auth/engine-options';
import { isThisComputer } from '~/server/browser/local-address';

import { SITE_SESSION_MS } from './tickets';
import type { SiteTickets } from './tickets';

const logger = getLogger(['visor', 'sites', 'mirror']);

export type SiteHost = { address: string; hostname: string; tls?: { cert: string; key: string } };

export type SiteOrigins = {
  mirrors: ReadonlyMap<string, string>;
  locals: ReadonlyMap<string, string>;
};

const OWN_COOKIE = new RegExp(
  `^\\s*(?:(?:__Secure-|__Host-)?${AUTH_COOKIE_PREFIX}\\.|${FRAME_COOKIE}=)`,
);

// Cookies go by host, not port, so the phone sends Visor's session here too; the site never sees it.
const siteCookies = (cookie: string) =>
  cookie
    .split(';')
    .filter((part) => part.trim() && !OWN_COOKIE.test(part))
    .map((part) => part.trim())
    .join('; ');

const swapOrigin = (value: string, origins: ReadonlyMap<string, string>) => {
  const { origin } = URL.parse(value) ?? {};
  const swapped = origin && value.startsWith(origin) ? origins.get(origin) : undefined;

  return swapped && origin ? `${swapped}${value.slice(origin.length)}` : value;
};

// A site sees requests as if made from the sites' own addresses, so its origin and CSRF checks, and
// an API's CORS list naming its client, still pass.
const upstreamHeaders = (request: Request, locals: SiteOrigins['locals'], withCookies: boolean) => {
  const headers = new Headers(request.headers);

  for (const name of [...HOP_HEADERS, 'host', 'accept-encoding', 'cookie']) headers.delete(name);

  const cookie = withCookies ? siteCookies(request.headers.get('cookie') ?? '') : '';

  if (cookie) headers.set('cookie', cookie);

  for (const name of ['origin', 'referer']) {
    const value = headers.get(name);

    if (value) headers.set(name, swapOrigin(value, locals));
  }

  return headers;
};

// The phone's page script sends credentials with every call it moves to a mirror, which needs its
// sign-in, so a site that lets the calling site's own origin in lets its mirror in with them. One that
// lets any origin in does so only for a call that carried none of its own cookies.
const allowMirror = (
  headers: Headers,
  asked: string,
  { mirrors, locals }: SiteOrigins,
  withSiteCookies: boolean,
) => {
  const allowed = headers.get('access-control-allow-origin');
  const anyone = allowed === '*' && !withSiteCookies;

  if (!locals.has(asked) || (!anyone && (!allowed || mirrors.get(allowed) !== asked))) return;

  headers.set('access-control-allow-origin', asked);
  headers.set('access-control-allow-credentials', 'true');

  const vary = headers.get('vary');

  if (!vary?.split(',').some((name) => ['origin', '*'].includes(name.trim().toLowerCase()))) {
    headers.set('vary', vary ? `${vary}, Origin` : 'Origin');
  }
};

// Fetch has already decoded the body. A site can't set Visor's own cookies, and a cookie for its own
// computer's name would match no address the phone has.
const downstreamHeaders = (
  source: Headers,
  request: Request,
  target: string,
  origins: SiteOrigins,
  withSiteCookies: boolean,
) => {
  const headers = new Headers(source);

  for (const name of [...HOP_HEADERS, 'content-encoding', 'set-cookie']) headers.delete(name);

  for (const cookie of source.getSetCookie()) {
    if (!OWN_COOKIE.test(cookie)) {
      headers.append('set-cookie', cookie.replaceAll(/;\s*domain=[^;]*/gi, ''));
    }
  }

  const given = source.get('location');
  const location = given === null ? undefined : URL.parse(given, target)?.href;
  const mirrored = location && swapOrigin(location, origins.mirrors);

  if (mirrored !== location && mirrored) headers.set('location', mirrored);

  allowMirror(headers, request.headers.get('origin') ?? '', origins, withSiteCookies);

  return headers;
};

const forward = async (
  request: Request,
  target: string,
  origins: SiteOrigins,
  signedIn: boolean,
) => {
  const { pathname, search } = new URL(request.url);

  const headers = upstreamHeaders(request, origins.locals, signedIn);

  try {
    const response = await fetch(`${target}${pathname}${search}`, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
      signal: request.signal,
    });

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: downstreamHeaders(response.headers, request, target, origins, headers.has('cookie')),
    });
  } catch (error) {
    if (request.signal.aborted) throw error;

    logger.warn('A site at {target} did not answer {method} {path}: {error}', {
      target,
      method: request.method,
      path: pathname,
      error,
    });

    return new Response(`${target} isn't answering.`, { status: 502 });
  }
};

type Message = string | Uint8Array<ArrayBuffer>;

type Relay = { url: string; protocols: string[]; upstream?: WebSocket; waiting: Message[] };

const websocket = {
  open: (socket: ServerWebSocket<Relay>) => {
    const { data } = socket;
    const upstream = new WebSocket(data.url, data.protocols);

    upstream.binaryType = 'arraybuffer';
    data.upstream = upstream;
    upstream.addEventListener('open', () => {
      for (const message of data.waiting.splice(0)) upstream.send(message);
    });
    upstream.addEventListener('message', (event) => {
      const payload: unknown = event.data;

      if (
        typeof payload === 'string' ||
        payload instanceof ArrayBuffer ||
        payload instanceof Uint8Array ||
        payload instanceof Blob
      ) {
        socket.send(payload);
      }
    });
    upstream.addEventListener('error', () => {
      data.waiting.length = 0;
      socket.close();
    });
    upstream.addEventListener('close', () => {
      data.waiting.length = 0;
      socket.close();
    });
  },
  message: (socket: ServerWebSocket<Relay>, received: string | Buffer) => {
    const { upstream, waiting } = socket.data;
    const message = typeof received === 'string' ? received : Uint8Array.from(received);

    if (upstream?.readyState === WebSocket.OPEN) upstream.send(message);
    else waiting.push(message);
  },
  close: (socket: ServerWebSocket<Relay>) => {
    socket.data.waiting.length = 0;
    socket.data.upstream?.close();
  },
};

const upgrade = (request: Request, bun: Server<Relay>, target: string) => {
  const { pathname, search } = new URL(request.url);

  const protocols = (request.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((protocol) => protocol.trim())
    .filter(Boolean);

  const data: Relay = {
    url: `${target.replace(/^http/, 'ws')}${pathname}${search}`,
    protocols,
    waiting: [],
  };

  const [protocol] = protocols;

  if (
    bun.upgrade(request, {
      data,
      ...(protocol ? { headers: { 'Sec-WebSocket-Protocol': protocol } } : {}),
    })
  ) {
    return undefined;
  }

  return new Response('That connection could not be upgraded.', { status: 400 });
};

const inUse = (error: unknown) => errorCode(error) === 'EADDRINUSE';

type Handler = (request: Request, bun: Server<Relay>) => Promise<Response | undefined>;

// A site keeps its own port where it's free, so its address reads the same; on this computer that
// port is the dev server's own, which a mirror must never shadow.
const listen = (host: SiteHost, port: number, fetch: Handler) => {
  const serve = (at: number) =>
    Bun.serve<Relay>({
      hostname: host.address,
      port: at,
      ...(host.tls ? { tls: host.tls } : {}),
      idleTimeout: 120,
      fetch,
      websocket,
    });

  // oxlint-disable-next-line visor/comments -- macOS refuses a port under 1024 on one address without root
  // The managed proxy's port 80, which every proxied site shares, can't be taken on the network address.
  if (isThisComputer(host.address) || port < 1024) return serve(0);

  try {
    return serve(port);
  } catch (error) {
    if (!inUse(error)) throw error;

    return serve(0);
  }
};

const refused = (why = '', status = 401) =>
  new Response(
    `${why ? `${why} ` : ''}Open this site from Visor on this device to sign in to it.`,
    {
      status,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    },
  );

// Cookies go by host, not port, so one session signs a device in to every mirror on the host, and
// mirrors differ only by port, so they're one site and SameSite=Lax carries it between them while a
// page from anywhere else can't send it. The name is Visor's, so a site never sees it and can't set it.
const sessionCookie = (secure: boolean) => `${secure ? '__Host-' : ''}${AUTH_COOKIE_PREFIX}.site`;

const cookieValue = (headers: Headers, name: string) =>
  (headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);

const seeOther = (location: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, ...(cookie ? { 'Set-Cookie': cookie } : {}) },
  });

// A browser always names the page opening a socket, and the session cookie alone would let any page
// on the host's other ports in.
const fromMirror = (request: Request, { mirrors }: SiteOrigins) =>
  [...mirrors.values()].includes(request.headers.get('origin') ?? '');

type Opened = { id: string; port: number; localUrl: string };

type Signing = { tickets: SiteTickets; origins: () => SiteOrigins };

// A browser sends a CORS preflight without cookies, so one from another of these sites goes through
// unsigned, and itself carries none to the site.
const isPreflight = (request: Request, origins: SiteOrigins) =>
  request.method === 'OPTIONS' &&
  request.headers.has('access-control-request-method') &&
  origins.locals.has(request.headers.get('origin') ?? '');

export const openMirror = (
  host: SiteHost,
  { id, port, localUrl }: Opened,
  { tickets, origins }: Signing,
) => {
  const target = new URL(localUrl).origin;
  const mirror = { origin: '' };
  const cookie = sessionCookie(Boolean(host.tls));

  const signedIn = (request: Request) => {
    const session = cookieValue(request.headers, cookie);

    return session !== undefined && tickets.admits(session);
  };

  const signIn = (request: Request, url: URL, ticket: string) => {
    // A redeemed ticket leaves the address, so a reload or a copied link never carries it.
    url.searchParams.delete(SITE_TICKET_PARAM);

    const clean = `${mirror.origin}${url.pathname}${url.search}`;

    if (tickets.redeem(id, ticket)) {
      const attributes = `Path=/; Max-Age=${SITE_SESSION_MS / 1000}; HttpOnly; SameSite=Lax`;

      return seeOther(
        clean,
        `${cookie}=${tickets.session()}; ${attributes}${host.tls ? '; Secure' : ''}`,
      );
    }

    return signedIn(request) ? seeOther(clean) : refused();
  };

  const answer = async (request: Request, bun: Server<Relay>) => {
    const url = new URL(request.url);
    const [ticket, ...more] = url.searchParams.getAll(SITE_TICKET_PARAM);

    if (more.length) return refused('That address carries more than one ticket.', 400);

    if (ticket !== undefined) return signIn(request, url, ticket);

    const signed = signedIn(request);
    const now = origins();

    if (!signed && !isPreflight(request, now)) return refused();

    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      return fromMirror(request, now) ? upgrade(request, bun, target) : refused('', 403);
    }

    return forward(request, target, now, signed);
  };

  const listener = listen(host, port, async (request, bun) => {
    const started = performance.now();
    const response = await answer(request, bun);

    logger.debug('{id} {method} {path} {status} {ms}ms', {
      id,
      method: request.method,
      path: new URL(request.url).pathname,
      status: response?.status ?? 101,
      ms: Math.round(performance.now() - started),
    });

    return response;
  });

  mirror.origin = `${host.tls ? 'https' : 'http'}://${host.hostname}:${listener.port}`;

  return {
    origin: mirror.origin,
    address: () => `${mirror.origin}/?${SITE_TICKET_PARAM}=${tickets.issue(id)}`,
    stop: () => listener.stop(true),
  };
};

export type Mirror = ReturnType<typeof openMirror>;

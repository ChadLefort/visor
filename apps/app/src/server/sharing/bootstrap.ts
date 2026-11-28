import { randomBytes } from 'node:crypto';

import { plainFingerprint } from '@visor/shared/certificates';
import { localLabel } from '@visor/shared/network-names';

import { createRateLimit } from '~/server/runtime/rate-limit';

import { mobileconfig } from './mobileconfig';
import { AUTHORITY_PATH, phonePage, PROFILE_PATH } from './phone-page';

/** The plain HTTP port a phone opens first, before it trusts Visor's HTTPS one. */
export const BOOTSTRAP_PORT = 3140;

const CODE_MS = 10 * 60_000;
const REQUESTS_PER_MINUTE = 120;

/** What a phone gets: only public material, the authority's certificate and where Visor is. */
export type PhoneMaterial = {
  name: string;
  label: string;
  /** Visor's HTTPS address. */
  url: string;
  hostname: string;
  address: string;
  authority: { certificate: string; der: Uint8Array; fingerprint: string };
};

type Listener = { stop: (force: boolean) => unknown };

type Listen = (options: {
  hostname: string;
  port: number;
  fetch: (
    request: Request,
    server: { requestIP: (request: Request) => { address: string } | null },
  ) => Response;
}) => Listener;

type BootstrapOptions = {
  listen?: Listen;
  now?: () => number;
  /** A phone downloaded the profile or certificate with a code, once per code. */
  onSetUp: () => void;
};

type Code = { until: number; client?: string; counted: boolean };

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const ended = () =>
  new Response(
    'This setup link has ended. Make a new one with Add a phone in Settings, Instances.',
    {
      status: 403,
      headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    },
  );

const notFound = () => new Response('Not found.', { status: 404, headers: SECURITY_HEADERS });

const download = (body: string | Uint8Array, type: string, file: string) =>
  new Response(typeof body === 'string' ? body : new Blob([new Uint8Array(body)]), {
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${file}"`,
    },
  });

const certificateName = (material: PhoneMaterial, extension: string) =>
  `${localLabel(material.hostname)}.${extension}`;

const page = (material: PhoneMaterial, code: string, request: Request) => {
  const nonce = randomBytes(16).toString('base64');
  const android = /Android/i.test(request.headers.get('user-agent') ?? '');

  return new Response(
    phonePage({
      platform: android ? 'android' : 'ios',
      name: material.name,
      url: material.url,
      code,
      fingerprint: plainFingerprint(material.authority.fingerprint),
      authorityUrl: `http://${material.hostname}:${BOOTSTRAP_PORT}${AUTHORITY_PATH}?code=${encodeURIComponent(code)}`,
      fileName: certificateName(material, 'crt'),
      nonce,
    }),
    {
      headers: {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${new URL(material.url).origin}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      },
    },
  );
};

type Route = (material: PhoneMaterial, code: string, request: Request) => Response;

// Each route hands out public material only; the code just keeps the page from being found.
const DOWNLOADS: Record<string, Route> = {
  [PROFILE_PATH]: (material) =>
    download(
      mobileconfig({ ...material.authority, label: material.label, url: material.url }),
      'application/x-apple-aspen-config',
      'visor.mobileconfig',
    ),
  [AUTHORITY_PATH]: (material) =>
    download(
      material.authority.der,
      'application/x-x509-ca-cert',
      certificateName(material, 'crt'),
    ),
  '/phone/ca.pem': (material) =>
    download(
      material.authority.certificate,
      'application/x-pem-file',
      certificateName(material, 'pem'),
    ),
};

const ROUTES: Record<string, Route> = { '/phone': page, ...DOWNLOADS };

type BootstrapState = {
  codes: Map<string, Code>;
  allow: () => boolean;
  now: () => number;
  onSetUp: () => void;
  running?: { key: string; listener: Listener; material: PhoneMaterial };
};

// A code works for ten minutes, for whichever device uses it first.
const take = (state: BootstrapState, code: string | null, client: string | undefined) => {
  for (const [key, entry] of state.codes) if (entry.until <= state.now()) state.codes.delete(key);

  const entry = code ? state.codes.get(code) : undefined;

  if (!entry || (entry.client && entry.client !== client)) return undefined;

  entry.client ??= client;

  return entry;
};

const handle = (state: BootstrapState, request: Request, client: string | undefined) => {
  const material = state.running?.material;
  const url = new URL(request.url);
  const route = ROUTES[url.pathname];
  const host = request.headers.get('host');

  if (!state.allow())
    return new Response('Too many requests.', { status: 429, headers: SECURITY_HEADERS });

  if (!material || !route || (request.method !== 'GET' && request.method !== 'HEAD'))
    return notFound();

  if (
    host !== `${material.hostname}:${BOOTSTRAP_PORT}` &&
    host !== `${material.address}:${BOOTSTRAP_PORT}`
  )
    return notFound();

  const code = url.searchParams.get('code');
  const entry = take(state, code, client);

  if (!entry || !code) return ended();

  if (Object.hasOwn(DOWNLOADS, url.pathname) && !entry.counted) {
    entry.counted = true;
    state.onSetUp();
  }

  return route(material, code, request);
};

/**
 * The small plain HTTP server Add a phone's QR opens, on the LAN address beside sharing. It answers
 * only its four routes, only with a code made in the last ten minutes, and only to the one device
 * that used the code first.
 */
export const createBootstrap = ({ listen, now = Date.now, onSetUp }: BootstrapOptions) => {
  const state: BootstrapState = {
    codes: new Map(),
    allow: createRateLimit(REQUESTS_PER_MINUTE, now),
    now,
    onSetUp,
  };

  const stop = () => {
    void state.running?.listener.stop(true);
    state.running = undefined;
  };

  return {
    /** Serves for this material, at its address, or stops when there's none. */
    update: (material: PhoneMaterial | undefined) => {
      const key = material ? `${material.address} ${material.hostname}` : '';

      if (state.running?.key === key && material) {
        state.running.material = material;

        return;
      }

      stop();

      if (!material) return;

      state.running = {
        key,
        material,
        listener: (listen ?? ((options) => Bun.serve(options)))({
          hostname: material.address,
          port: BOOTSTRAP_PORT,
          fetch: (request, server) => handle(state, request, server.requestIP(request)?.address),
        }),
      };
    },
    /** A new one-time setup address for a phone, good for ten minutes. */
    issue: () => {
      if (!state.running) return undefined;

      const code = randomBytes(12).toString('base64url');
      const until = now() + CODE_MS;

      state.codes.set(code, { until, counted: false });

      const { hostname, authority } = state.running.material;
      const fingerprint = plainFingerprint(authority.fingerprint);

      // The QR is read off this screen, so the fingerprint in it is one the network can't change,
      // unlike anything the plain HTTP page says. An app that scans it pins by this.
      return {
        url: `http://${hostname}:${BOOTSTRAP_PORT}/phone?code=${code}&ca=${fingerprint}`,
        fingerprint,
        until,
      };
    },
    close: stop,
  };
};

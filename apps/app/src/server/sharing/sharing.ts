import { createPrivateKey, X509Certificate } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { isAbsolute } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { FRAME_API_PATH, FRAME_APP_HEADER, FRAME_CA_HEADER } from '@visor/frame-shared/wire/frame';
import { FRAME_BUILD_HEADER, FRAME_SIGNER_HEADER } from '@visor/frame-shared/wire/update';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';
import { IMAGE_REFS_HEADER } from '@visor/shared/images/attachments';
import { HOME_ASSISTANT_VOICE_PATH } from '@visor/shared/integrations/home-assistant';
import { LINK_SIGNED_HEADERS } from '@visor/shared/link/link';
import { cookieNameRegex } from 'better-auth/cookies';

import { compressResponse } from '~/lib/compression.server';
import { HOP_HEADERS } from '~/lib/http/hop-headers.server';
import { killWithGrace } from '~/lib/processes/process-termination.server';
import { KEYED_PATHS } from '~/server/api/keyed-paths';
import { AUTH_COOKIE_PREFIX } from '~/server/auth/engine-options';
import {
  atHost,
  isOfflineProbe,
  isPageNavigation,
  requestOrigin,
} from '~/server/auth/request-policy';
import { privateStat, readPrivateFile } from '~/server/files/private-files';
import { isFramePagePath } from '~/server/frame/page';
import type { SiteHost } from '~/server/sites/mirror';

import { sharingClientHeader } from './client-header';
import { bonjourPublisher } from './mdns';
import { isLanAddress, LOCAL_HOSTNAME } from './rules';

const logger = getLogger(['visor', 'sharing', 'lan']);

export type LanSharingResource = {
  url: string;
  fingerprint: string;
  close: () => Promise<void>;
  status: () => 'starting' | 'advertising' | 'failed' | 'closed';
  siteHost: () => SiteHost;
};

export class LanSharingCleanupError extends Error {
  constructor(readonly resource: LanSharingResource) {
    super('LAN sharing cleanup is incomplete. Retain backend ownership and retry closing sharing.');
    this.name = 'LanSharingCleanupError';
  }
}

type SharingInput = {
  root: string;
  privateOrigin: string;
  hostname: string;
  address: string;
  certificateFile?: string;
  privateKeyFile?: string;
  tls?: { cert: string; key: string };
  passwordConfigured: boolean;
  assertOwner: () => Promise<void>;
};

type ListenerOptions = {
  hostname: string;
  port: number;
  tls: { cert: string; key: string };
  http2?: boolean;
  idleTimeout?: number;
  maxRequestBodySize?: number;
  fetch: (
    request: Request,
    server?: {
      requestIP?: (request: Request) => { address: string } | null;
      timeout?: (request: Request, seconds: number) => void;
    },
  ) => Promise<Response>;
};

// Bun can lose a connection's address; the backend must still never read the request as loopback.
const UNKNOWN_CLIENT = 'unknown';

/**
 * Bun drops a request that sends nothing for 10 seconds by default. Some wait quietly longer: a
 * Home Assistant voice request while Visor works, Whisper on a long voice message, the first Listen
 * while Piper's voice downloads, and GitHub logs. So every request gets two minutes.
 */
const IDLE_SECONDS = 120;

// oxlint-disable-next-line visor/comments -- devvm can build an image first, and saves an agent's history before it deletes a VM; a cron's script can take an hour; removing archived chats can delete many VMs
const mayTakeLong = ({ method, url }: Request) => {
  const { pathname } = new URL(url);

  return (
    method === 'POST' &&
    (pathname === API_PATHS.chats ||
      pathname.startsWith(`${API_PATHS.vms}/`) ||
      /^\/api\/(crons\/[^/]+\/run|storage\/[^/]+\/remove)$/.test(pathname))
  );
};

type Publisher = {
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill: (signal: 'SIGTERM' | 'SIGKILL') => void;
};

type Listener = { stop: (force: boolean) => void | Promise<unknown> };

type SharingDependencies = {
  listen?: (options: ListenerOptions) => Listener;
  spawn?: (command: string[]) => Publisher;
  stopStale?: () => void;
  fetch?: (request: Request, options: { redirect: 'manual'; timeout?: false }) => Promise<Response>;
  interfaces?: typeof networkInterfaces;
};

const forbidden = (status = 403) =>
  new Response('LAN sharing request rejected.', {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });

const blockedPath = (path: string) => {
  // Do not let URL normalization or a second decoder turn a public route into a private capability.
  if (/%(?:2f|5c|2e|25|00)/i.test(path) || /[\\;]|\/\//.test(path)) {
    return true;
  }

  try {
    const decoded = decodeURIComponent(path).toLowerCase();

    return (
      /\p{Cc}/u.test(decoded) ||
      /^\/api\/auth\/(?:local|private|launch|handoff|claim)/.test(decoded) ||
      /^\/api\/local-backend(?:\/|$)/.test(decoded)
    );
  } catch {
    return true;
  }
};

const requestHeaders = [
  'accept',
  'accept-language',
  'content-type',
  'cookie',
  'if-none-match',
  'if-modified-since',
  'last-event-id',
  'range',
  IMAGE_REFS_HEADER.toLowerCase(),
];

// oxlint-disable-next-line visor/comments -- MCP 2026-07-28 refuses a request without these with a 400
const mcpHeaders = ['mcp-protocol-version', 'mcp-method', 'mcp-name'];

const frameHeaders = [FRAME_APP_HEADER, FRAME_BUILD_HEADER, FRAME_SIGNER_HEADER, FRAME_CA_HEADER];

const AUTH_COOKIE = `${AUTH_COOKIE_PREFIX}.`;
const SECURE_PREFIX = '__Secure-';
const SECURE_AUTH_COOKIE = `${SECURE_PREFIX}${AUTH_COOKIE}`;

const publicSetCookie = (cookie: string) => {
  const trimmed = cookie.trimStart();
  const named = trimmed.startsWith(AUTH_COOKIE) ? `${SECURE_PREFIX}${trimmed}` : cookie;

  return /;\s*secure(?:;|$)/i.test(named) ? named : `${named}; Secure`;
};

const upstreamCookie = (header: string) => {
  const kept: string[] = [];

  for (const part of header.split(';')) {
    // Browsers strip only spaces and tabs before applying the __Secure- rule, so trimming more
    // (String.trim also drops U+00A0) would let a planted cookie pass as a secure one.
    const entry = part.replaceAll(/^[ \t]+|[ \t]+$/g, '');

    if (!entry) continue;

    const eq = entry.indexOf('=');
    const name = (eq === -1 ? entry : entry.slice(0, eq)).replace(/[ \t]+$/, '');

    if (!cookieNameRegex.test(name)) continue;

    // Unprefixed visor.* cookies can be planted over plain HTTP on the same host;
    // only __Secure-visor.* cookies came from HTTPS and satisfy auth checks.
    if (name.startsWith(AUTH_COOKIE)) continue;

    if (eq !== -1 && name.startsWith(SECURE_AUTH_COOKIE)) {
      kept.push(`${name.slice(SECURE_PREFIX.length)}${entry.slice(eq)}`);
      continue;
    }

    kept.push(entry);
  }

  return kept.length > 0 ? kept.join('; ') : null;
};

const responseHeaders = (source: Headers, privateOrigin: string, publicOrigin: string) => {
  const headers = new Headers(source);

  // Fetch may decode the body; let the TLS listener frame the streamed bytes.
  for (const name of [
    ...HOP_HEADERS,
    'content-encoding',
    'access-control-allow-origin',
    'access-control-allow-credentials',
  ]) {
    headers.delete(name);
  }

  headers.delete('set-cookie');

  for (const cookie of source.getSetCookie()) {
    headers.append('set-cookie', publicSetCookie(cookie));
  }

  const location = headers.get('location');

  if (location) {
    try {
      const target = new URL(location);

      if (target.origin === privateOrigin && !target.username && !target.password) {
        headers.set('location', `${publicOrigin}${target.pathname}${target.search}${target.hash}`);
      }
    } catch {
      // Relative redirects already resolve against the public origin.
    }
  }

  return headers;
};

const isKeyed = (request: Request, url: URL) => KEYED_PATHS.get(url.pathname) === request.method;

const isMermaidScript = (request: Request, url: URL) =>
  request.method === 'GET' && url.pathname === MERMAID_SCRIPT_PATH;

const rejectedRequest = (request: Request, url: URL, publicOrigin: string) => {
  const origin = requestOrigin(request, publicOrigin);
  const site = request.headers.get('sec-fetch-site');
  const safe = request.method === 'GET' || request.method === 'HEAD';
  const server = isKeyed(request, url) && origin === null && site === null;

  return (
    url.origin !== publicOrigin ||
    !atHost(request, publicOrigin) ||
    (origin !== null && origin !== publicOrigin) ||
    (!safe && !server && origin !== publicOrigin) ||
    (site !== null &&
      site !== 'same-origin' &&
      !(safe && site === 'none') &&
      !isPageNavigation(request) &&
      !isOfflineProbe(request) &&
      !isMermaidScript(request, url)) ||
    blockedPath(url.pathname)
  );
};

const upstreamHeaders = (request: Request, url: URL, privateOrigin: string, client: string) => {
  const headers = new Headers();
  const keyed = isKeyed(request, url);
  const frame = url.pathname.startsWith(`${FRAME_API_PATH}/`);

  for (const name of frame ? [...requestHeaders, ...frameHeaders] : requestHeaders) {
    const raw = request.headers.get(name);

    if (raw === null) continue;

    const value = name === 'cookie' ? upstreamCookie(raw) : raw;

    if (value !== null) {
      headers.set(name, value);
    }
  }

  for (const name of keyed ? ['authorization', ...LINK_SIGNED_HEADERS, ...mcpHeaders] : []) {
    const value = request.headers.get(name);

    if (value !== null) headers.set(name, value);
  }

  headers.set('host', new URL(privateOrigin).host);
  headers.set('origin', privateOrigin);
  headers.set('sec-fetch-site', 'same-origin');
  headers.set('accept-encoding', 'identity');

  for (const [name, value] of Object.entries(sharingClientHeader(client))) headers.set(name, value);

  return headers;
};

// Neither a wall frame nor Home Assistant's container resolves `.local` names, so each reaches its
// own routes, and nothing else, by the LAN address itself: the frame's page and API, and the voice
// route Home Assistant signs with its key.
const byAddress = (request: Request, url: URL) =>
  isFramePagePath(url.pathname) ||
  url.pathname.startsWith(`${FRAME_API_PATH}/`) ||
  (url.pathname === HOME_ASSISTANT_VOICE_PATH && isKeyed(request, url));

const proxy = (
  privateOrigin: string,
  { publicOrigin, frameOrigin }: { publicOrigin: string; frameOrigin: string },
  fetchBackend: NonNullable<SharingDependencies['fetch']>,
) => {
  return async (request: Request, client: string) => {
    const url = new URL(request.url);

    const origin =
      url.origin === frameOrigin && byAddress(request, url) ? frameOrigin : publicOrigin;

    if (rejectedRequest(request, url, origin)) {
      return forbidden();
    }

    const headers = upstreamHeaders(request, url, privateOrigin, client);

    try {
      const upstream = new Request(`${privateOrigin}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body: request.body,
        signal: request.signal,
      });

      // oxlint-disable-next-line visor/comments -- Bun's fetch gives up after 5 quiet minutes
      const response = await fetchBackend(upstream, {
        redirect: 'manual',
        ...(mayTakeLong(request) ? { timeout: false } : {}),
      });

      return await compressResponse(
        request,
        new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: responseHeaders(response.headers, privateOrigin, origin),
        }),
      );
    } catch (error) {
      logger.warn('A shared request could not reach the private backend: {error}', { error });

      return forbidden(502);
    }
  };
};

const stopPublisher = async (publisher: Publisher) => {
  const escalation = killWithGrace((signal) => publisher.kill(signal), 1000);

  try {
    await publisher.exited;
  } finally {
    clearTimeout(escalation);
  }
};

const validateSharingInput = (input: SharingInput, deps: SharingDependencies) => {
  const uid = process.getuid?.();
  const privateUrl = new URL(input.privateOrigin);
  const { hostname } = input;
  const port = Number(privateUrl.port || '80');

  if (!['darwin', 'linux'].includes(process.platform) || uid === undefined) {
    throw new Error('Sharing on this network requires macOS or Linux and an OS filesystem owner.');
  }

  if (
    port < 1 ||
    input.privateOrigin !== privateUrl.origin ||
    privateUrl.protocol !== 'http:' ||
    privateUrl.hostname !== '127.0.0.1' ||
    privateUrl.username ||
    privateUrl.password
  ) {
    throw new Error('Sharing requires the exact private HTTP loopback origin.');
  }

  if (!LOCAL_HOSTNAME.test(hostname)) {
    throw new Error('Provide a single-label lowercase .local hostname.');
  }

  if (
    !isLanAddress(input.address) ||
    !Object.values((deps.interfaces ?? networkInterfaces)())
      .flat()
      .some((item) => item?.family === 'IPv4' && !item.internal && item.address === input.address)
  ) {
    throw new Error('Provide one specific local non-loopback IPv4 interface address.');
  }

  if (!isAbsolute(input.root) || /\p{Cc}/u.test(input.root)) {
    throw new Error('Provide an absolute private profile root.');
  }

  return { uid, hostname, port };
};

const readTlsFiles = async (input: SharingInput, uid: number) => {
  if (!input.certificateFile || !input.privateKeyFile) {
    throw new Error('TLS requires a certificate and key.');
  }

  return {
    cert: await readPrivateFile(input.certificateFile, uid, 65_536),
    key: await readPrivateFile(input.privateKeyFile, uid, 65_536),
  };
};

const readSharingTls = async (input: SharingInput, uid: number, hostname: string) => {
  await privateStat(input.root, 'directory', uid);

  const { cert, key } = input.tls ?? (await readTlsFiles(input, uid));
  const leaf = new X509Certificate(cert);
  const now = Date.now();

  if (
    leaf.ca ||
    !leaf.checkHost(hostname, { subject: 'never', wildcards: false }) ||
    Date.parse(leaf.validFrom) > now ||
    Date.parse(leaf.validTo) <= now ||
    !leaf.checkPrivateKey(createPrivateKey(key))
  ) {
    throw new Error('TLS requires a current matching leaf certificate for the sharing hostname.');
  }

  return { cert, key, fingerprint: leaf.fingerprint256 };
};

type SharingSession = {
  state: ReturnType<LanSharingResource['status']>;
  publisher?: Publisher;
  closing?: Promise<void>;
  rollback?: Promise<void>;
  listenerStopped: boolean;
  publisherStopped: boolean;
};

const stopListener = async (session: SharingSession, listener: Listener) => {
  if (!session.listenerStopped) {
    await listener.stop(true);
    session.listenerStopped = true;
  }
};

const stopOwnedPublisher = async (session: SharingSession) => {
  if (session.publisher && !session.publisherStopped) {
    await stopPublisher(session.publisher);
    session.publisherStopped = true;
  }
};

const closeSharing = (session: SharingSession, listener: Listener): Promise<void> => {
  if (session.closing) {
    return session.closing;
  }

  const wasFailed = session.state === 'failed';

  session.state = 'failed';
  session.closing = (async () => {
    const results = await Promise.allSettled([
      stopListener(session, listener),
      stopOwnedPublisher(session),
    ]);

    if (results.some((result) => result.status === 'rejected')) {
      throw new Error('LAN sharing resources could not close safely.');
    }

    session.state = wasFailed ? 'failed' : 'closed';
  })();

  void session.closing.catch(() => {
    session.closing = undefined;
  });

  return session.closing;
};

const spawnPublisher = (
  input: SharingInput,
  hostname: string,
  port: number,
  deps: SharingDependencies,
) => {
  const { command, stopStale } = bonjourPublisher(hostname, port, input.address);

  (deps.stopStale ?? stopStale)();

  return (
    deps.spawn ??
    ((args) =>
      Bun.spawn(args, {
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
      }))
  )(command);
};

type PublisherWatch = {
  session: SharingSession;
  hostname: string;
  service: boolean;
  address: boolean;
  ready: () => void;
  failed: (reason: string) => void;
};

// Another Mac sharing on the network already holds "Visor", so Bonjour names this one
// "Visor (2)". The hostname record is what has to be ours.
const SERVICE_REGISTERED =
  /Got a reply for service Visor(?: \(\d+\))?\._https\._tcp\.local\.: Name now registered and active/;

const PUBLISHER_COMPLAINT = /error|failed|in use|removed/i;

const PUBLISHER_TIMEOUT_MS = 5000;

const noteRegistrations = (lines: string[], watch: PublisherWatch) => {
  for (const line of lines) {
    watch.service ||= SERVICE_REGISTERED.test(line);
    watch.address ||= line.includes(
      `Got a reply for record ${watch.hostname}: Name now registered and active`,
    );
  }

  if (watch.service && watch.address && watch.session.state === 'starting') {
    watch.session.state = 'advertising';
    watch.ready();
  }
};

const monitorPublisher = async (stream: ReadableStream<Uint8Array>, watch: PublisherWatch) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = '';

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      pending += decoder.decode(value, { stream: true });

      if (pending.length > 16_384) {
        watch.failed('printed more than a publisher should');

        return;
      }

      const complaint = pending.split('\n').find((line) => PUBLISHER_COMPLAINT.test(line));

      if (complaint) {
        watch.failed(`printed "${complaint.trim().slice(0, 200)}"`);

        return;
      }

      const lines = pending.split('\n');

      pending = lines.pop() ?? '';
      noteRegistrations(lines, watch);
    }
  } catch {
    watch.failed('output could not be read');
  } finally {
    reader.releaseLock();
  }
};

const watchPublisher = (
  session: SharingSession,
  child: Publisher,
  hostname: string,
  close: () => Promise<void>,
) => {
  let ready: () => void = () => {};
  let fail: (error: Error) => void = () => {};

  const readiness = new Promise<void>((resolve, reject) => {
    ready = resolve;
    fail = reject;
  });

  const failed = (reason: string) => {
    if (session.state === 'failed' || session.state === 'closed') {
      return;
    }

    logger.warning('LAN sharing stopped because the mDNS publisher {reason}.', { reason });
    session.state = 'failed';
    fail(new Error('The owned mDNS publisher failed or stopped.'));
    session.rollback = close();
    void session.rollback.catch(() => {
      logger.warning('LAN sharing could not finish rollback.');
    });
  };

  const watch: PublisherWatch = {
    session,
    hostname,
    service: false,
    address: false,
    ready,
    failed,
  };

  void monitorPublisher(child.stdout, watch);
  void monitorPublisher(child.stderr, watch);
  void child.exited.then(
    (code) => {
      if (!session.closing) {
        failed(`exited with code ${code}`);
      }
    },
    () => failed('could not be watched'),
  );

  return { readiness, failed };
};

const awaitPublisher = async (
  session: SharingSession,
  child: Publisher,
  hostname: string,
  close: () => Promise<void>,
) => {
  const { readiness, failed } = watchPublisher(session, child, hostname, close);

  const timeout = setTimeout(
    () => failed(`did not register within ${PUBLISHER_TIMEOUT_MS} ms`),
    PUBLISHER_TIMEOUT_MS,
  );

  try {
    await readiness;

    if (session.closing || session.rollback) {
      throw new Error('The owned mDNS publisher stopped during startup.');
    }
  } finally {
    clearTimeout(timeout);
  }
};

const prepareSharing = async (input: SharingInput, deps: SharingDependencies) => {
  if (!input.passwordConfigured) {
    throw new Error('Configure an owner password before enabling network access.');
  }

  await input.assertOwner();

  const { uid, hostname, port } = validateSharingInput(input, deps);
  const tls = await readSharingTls(input, uid, hostname);

  await input.assertOwner();

  return { hostname, port, ...tls };
};

const listenForSharing = (
  session: SharingSession,
  handle: (request: Request, client: string) => Promise<Response>,
  options: Omit<ListenerOptions, 'fetch'>,
  deps: SharingDependencies,
) =>
  (deps.listen ?? ((listenerOptions) => Bun.serve(listenerOptions)))({
    ...options,
    // oxlint-disable-next-line visor/comments -- how URLSession and OkHttp pool HTTP/2 connections
    // When a network goes silent, both put a reopened stream back on the same dead HTTP/2 connection,
    // so the iPhone app and a wall frame stayed offline for minutes. Over HTTP/1.1 they connect anew.
    http2: false,
    idleTimeout: IDLE_SECONDS,
    // oxlint-disable-next-line visor/comments
    // Bun refuses a body over 128 MB by default, and an upload of any size passes through here.
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    fetch: async (request, server) => {
      if (session.state !== 'advertising') return forbidden(503);

      if (mayTakeLong(request)) server?.timeout?.(request, 0);

      return handle(request, server?.requestIP?.(request)?.address ?? UNKNOWN_CLIENT);
    },
  });

export const startLanSharing = async (
  input: SharingInput,
  deps: SharingDependencies = {},
): Promise<LanSharingResource> => {
  const { hostname, port, cert, key, fingerprint } = await prepareSharing(input, deps);
  const publicOrigin = `https://${hostname}${port === 443 ? '' : `:${port}`}`;
  const frameOrigin = `https://${input.address}${port === 443 ? '' : `:${port}`}`;
  const handle = proxy(input.privateOrigin, { publicOrigin, frameOrigin }, deps.fetch ?? fetch);

  const session: SharingSession = {
    state: 'starting',
    listenerStopped: false,
    publisherStopped: false,
  };

  const listener = listenForSharing(
    session,
    handle,
    { hostname: input.address, port, tls: { cert, key } },
    deps,
  );

  const close = () => closeSharing(session, listener);

  const resource: LanSharingResource = {
    url: publicOrigin,
    fingerprint,
    close,
    status: () => session.state,
    siteHost: () => ({ address: input.address, hostname, tls: { cert, key } }),
  };

  // oxlint-disable-next-line visor/comments -- dns-sd is only on a Mac, Avahi only on Linux
  // Only a Mac's name comes from the publisher below. On Linux the advertiser publishes it with
  // Avahi, so the server serves at once.
  if (process.platform !== 'darwin') {
    session.state = 'advertising';

    return resource;
  }

  try {
    session.publisher = spawnPublisher(input, hostname, port, deps);
    await awaitPublisher(session, session.publisher, hostname, close);

    return resource;
  } catch (error) {
    session.state = 'failed';

    try {
      await (session.rollback ?? close());
    } catch {
      throw new LanSharingCleanupError(resource);
    }

    throw error;
  }
};

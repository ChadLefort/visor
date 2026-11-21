import { createPrivateKey, randomBytes, X509Certificate } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { isAbsolute } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { FRAME_API_PATH, FRAME_APP_HEADER, FRAME_CA_HEADER } from '@visor/shared/frame';
import { FRAME_BUILD_HEADER, FRAME_SIGNER_HEADER } from '@visor/shared/frame-update';
import { HOME_ASSISTANT_VOICE_PATH } from '@visor/shared/integrations/home-assistant';
import { LINK_INSTANCE_HEADER, LINKED_SIGN_IN_PATH } from '@visor/shared/link';
import { HTTPS_SERVICE } from '@visor/shared/network-names';

import { compressResponse } from '@/lib/compression.server';
import { killWithGrace } from '@/lib/process-termination.server';
import { atHost, isApiPath, isOfflineProbe, requestOrigin } from '@/server/auth/request-policy';
import { privateStat, readPrivateFile } from '@/server/files/private-files';
import { isFramePagePath } from '@/server/frame/page';
import { KEYED_PATHS } from '@/server/keyed-paths';

import { DEFAULT_HOSTNAME, isLanAddress, LOCAL_HOSTNAME } from './rules';

const logger = getLogger(['visor', 'local-backend', 'sharing', 'sharing']);

export type LanSharingResource = {
  url: string;
  /** The certificate's SHA-256, which Home Assistant pins instead of trusting a local CA. */
  fingerprint: string;
  close: () => Promise<void>;
  status: () => 'starting' | 'advertising' | 'failed' | 'closed';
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
  hostname?: string;
  address: string;
  /** The owner's own certificate files, or the certificate Visor issued itself as `tls`. */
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
  idleTimeout?: number;
  fetch: (
    request: Request,
    server?: { requestIP?: (request: Request) => { address: string } | null },
  ) => Promise<Response>;
};

/**
 * Who the proxy is passing a request along for. Sign-in attempts are counted per client, and
 * every proxied request reaches the backend from loopback, so the proxy names the client itself.
 * The proxy never forwards one it was sent, and signs its own with a secret only this process
 * knows, so another program on this machine can't name a client either.
 */
const SHARING_CLIENT_HEADER = 'x-visor-client';
const SHARING_PROOF = randomBytes(18).toString('base64url');

export const sharingClientHeader = (client: string) => ({
  [SHARING_CLIENT_HEADER]: `${SHARING_PROOF} ${client}`,
});

/** The client this process's proxy named, if it did. */
export const sharingClient = (headers: Headers) => {
  const [proof, client] = headers.get(SHARING_CLIENT_HEADER)?.split(' ') ?? [];

  return proof === SHARING_PROOF ? client : undefined;
};

/**
 * Bun drops a request that sends nothing for 10 seconds by default. Some wait quietly longer: a
 * Home Assistant voice request while Visor works, Whisper on a long voice message, the first Listen
 * while Piper's voice downloads, and GitHub logs. So every request gets two minutes.
 */
const IDLE_SECONDS = 120;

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
  fetch?: (request: Request, options: { redirect: 'manual' }) => Promise<Response>;
  interfaces?: typeof networkInterfaces;
  platform?: string;
  now?: () => number;
  publisherTimeoutMs?: number;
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
    // Malformed paths are refused before proxying to the private backend.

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
];

// What a frame's native app says of itself on its own API: its version and the authorities it
// trusts, which Settings shows, and its build and signer, without which Visor offers it no update.
// The frame's routes check each.
const frameHeaders = [FRAME_APP_HEADER, FRAME_BUILD_HEADER, FRAME_SIGNER_HEADER, FRAME_CA_HEADER];

const responseHeaders = (source: Headers, privateOrigin: string, publicOrigin: string) => {
  const headers = new Headers(source);

  // Fetch may decode the body; let the TLS listener frame the streamed bytes.
  for (const name of [
    'connection',
    'keep-alive',
    'transfer-encoding',
    'content-encoding',
    'content-length',
    'upgrade',
    'proxy-authenticate',
    'proxy-authorization',
    'access-control-allow-origin',
    'access-control-allow-credentials',
  ]) {
    headers.delete(name);
  }

  headers.delete('set-cookie');

  for (const cookie of source.getSetCookie()) {
    headers.append('set-cookie', /;\s*secure(?:;|$)/i.test(cookie) ? cookie : `${cookie}; Secure`);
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

// Home Assistant's voice integration, Homepage's widget and other instances are servers with
// their own keys, not browsers with cookies.
const isKeyed = (request: Request, url: URL) => KEYED_PATHS.get(url.pathname) === request.method;

// Opening a page from a link elsewhere, like a dashboard or another instance, is just a page load.
// Another instance's app may also show this one inside it, but only from the same site, and
// the page's CSP then names which instances. The API is never a page, so it stays same-origin.
const isNavigation = (request: Request, url: URL, safe: boolean) => {
  const dest = request.headers.get('sec-fetch-dest');
  const site = request.headers.get('sec-fetch-site');

  // A linked sign-in is opened like a page, then sends the owner on to one.
  const page = !isApiPath(url.pathname) || url.pathname === LINKED_SIGN_IN_PATH;

  return (
    safe &&
    page &&
    request.headers.get('sec-fetch-mode') === 'navigate' &&
    (dest === 'document' || (dest === 'iframe' && site === 'same-site'))
  );
};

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
      !isNavigation(request, url, safe) &&
      !isOfflineProbe(request)) ||
    blockedPath(url.pathname)
  );
};

const upstreamHeaders = (
  request: Request,
  url: URL,
  privateOrigin: string,
  client: string | undefined,
) => {
  const headers = new Headers();
  const keyed = isKeyed(request, url);
  const frame = url.pathname.startsWith(`${FRAME_API_PATH}/`);

  for (const name of frame ? [...requestHeaders, ...frameHeaders] : requestHeaders) {
    const value = request.headers.get(name);

    if (value !== null) {
      headers.set(name, value);
    }
  }

  const authorization = request.headers.get('authorization');
  const instance = request.headers.get(LINK_INSTANCE_HEADER);

  if (keyed && authorization) headers.set('authorization', authorization);

  // A linked instance names itself beside its key.
  if (keyed && instance) headers.set(LINK_INSTANCE_HEADER, instance);

  headers.set('host', new URL(privateOrigin).host);
  headers.set('origin', privateOrigin);
  headers.set('sec-fetch-site', 'same-origin');
  // Loopback gains nothing from compression; the proxy compresses for the phone instead.
  headers.set('accept-encoding', 'identity');

  if (client)
    for (const [name, value] of Object.entries(sharingClientHeader(client)))
      headers.set(name, value);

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
  return async (request: Request, client?: string) => {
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

      const response = await fetchBackend(upstream, { redirect: 'manual' });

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

// A backend that dies without closing leaves its publisher running, still announcing the name with
// nothing behind it. Only one backend shares at a time, so any other Visor publisher of ours is stale.
const stopStalePublishers = () => {
  const found = Bun.spawnSync(
    ['/usr/bin/pgrep', '-u', String(process.getuid?.() ?? ''), '-f', '^/usr/bin/dns-sd -P Visor '],
    { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } },
  );

  for (const pid of found.stdout.toString().split('\n').map(Number)) {
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;

    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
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
  const hostname = input.hostname ?? DEFAULT_HOSTNAME;
  const port = Number(privateUrl.port || '80');

  if (!['darwin', 'linux'].includes(deps.platform ?? process.platform) || uid === undefined) {
    throw new Error('LAN sharing requires macOS or Linux and an OS filesystem owner.');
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
  if (!input.certificateFile || !input.privateKeyFile)
    throw new Error('TLS requires a certificate and key.');

  return {
    cert: await readPrivateFile(input.certificateFile, uid, 65536),
    key: await readPrivateFile(input.privateKeyFile, uid, 65536),
  };
};

const readSharingTls = async (
  input: SharingInput,
  uid: number,
  hostname: string,
  deps: SharingDependencies,
) => {
  await privateStat(input.root, 'directory', uid);

  const { cert, key } = input.tls ?? (await readTlsFiles(input, uid));
  const leaf = new X509Certificate(cert);
  const now = (deps.now ?? Date.now)();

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
    // The caller receives the close failure; another close may retry cleanup.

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
  const command = [
    '/usr/bin/dns-sd',
    '-P',
    'Visor',
    HTTPS_SERVICE,
    'local.',
    String(port),
    hostname,
    input.address,
  ];

  if (!deps.spawn) stopStalePublishers();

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
  failed: () => void;
};

// Another Mac sharing on the network already holds "Visor", so Bonjour names this one
// "Visor (2)". The hostname record is what has to be ours.
const SERVICE_REGISTERED =
  /Got a reply for service Visor(?: \(\d+\))?\._https\._tcp\.local\.: Name now registered and active/;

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

      if (pending.length > 16384 || /error|failed|in use|removed/i.test(pending)) {
        watch.failed();

        return;
      }

      const lines = pending.split('\n');

      pending = lines.pop() ?? '';
      noteRegistrations(lines, watch);
    }
  } catch {
    watch.failed();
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

  const failed = () => {
    if (session.state === 'failed' || session.state === 'closed') {
      return;
    }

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
  void child.exited.then(() => {
    if (!session.closing) {
      failed();
    }
  }, failed);

  return { readiness, failed };
};

const awaitPublisher = async (
  session: SharingSession,
  child: Publisher,
  hostname: string,
  close: () => Promise<void>,
  timeoutMs: number,
) => {
  const { readiness, failed } = watchPublisher(session, child, hostname, close);
  const timeout = setTimeout(failed, timeoutMs);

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
  if (input.passwordConfigured !== true) {
    throw new Error('Configure an owner password before enabling LAN sharing.');
  }

  await input.assertOwner();

  const { uid, hostname, port } = validateSharingInput(input, deps);
  const tls = await readSharingTls(input, uid, hostname, deps);

  await input.assertOwner();

  return { hostname, port, ...tls };
};

const listenForSharing = (
  session: SharingSession,
  handle: (request: Request, client?: string) => Promise<Response>,
  options: Omit<ListenerOptions, 'fetch'>,
  deps: SharingDependencies,
) =>
  (deps.listen ?? ((listenerOptions) => Bun.serve(listenerOptions)))({
    ...options,
    idleTimeout: IDLE_SECONDS,
    fetch: async (request, server) =>
      session.state === 'advertising'
        ? handle(request, server?.requestIP?.(request)?.address)
        : forbidden(503),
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
  };

  // Linux has no dns-sd; a reverse proxy and local DNS give the server its name, so it serves at once.
  if ((deps.platform ?? process.platform) !== 'darwin') {
    session.state = 'advertising';

    return resource;
  }

  try {
    session.publisher = spawnPublisher(input, hostname, port, deps);
    await awaitPublisher(
      session,
      session.publisher,
      hostname,
      close,
      deps.publisherTimeoutMs ?? 5000,
    );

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

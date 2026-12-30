import { afterEach, beforeAll, expect, it, setSystemTime, vi } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:tls';
import { zstdDecompressSync } from 'node:zlib';

import type { ConversationId } from '@earendil-works/pi-durable';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { FRAME_APP_HEADER, FRAME_CA_HEADER } from '@visor/frame-shared/wire/frame';
import { FRAME_BUILD_HEADER, FRAME_SIGNER_HEADER } from '@visor/frame-shared/wire/update';
import {
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser/browser-extension';
import {
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser/browser-extension-control';
import { MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import {
  LINK_BACKEND_PATH,
  LINK_INSTANCE_HEADER,
  LINK_SIGNED_HEADERS,
} from '@visor/shared/link/link';
import { PATCH_GROWTH_HEADERS, wantsPatchGrowth } from '@visor/shared/streams/snapshot-patch';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { Hono } from 'hono';

import { createExtensionLinkedRoutes } from '~/server/browser-extension/linked-route';
import { createBrowserExtension } from '~/server/browser-extension/service';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { parseBackendAction } from '~/server/link/backends';
import { quietLinkParts, savedLinks, signedPost } from '~/server/link/link-state.fixture';
import { createLinkService } from '~/server/link/service';
import { answers, closeAgentMcp, openAgentMcp, tool } from '~/server/mcp/agent-mcp.fixture';
import { createMcpRoute } from '~/server/mcp/route';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import { sharingClient } from './client-header';
import { LanSharingCleanupError, startLanSharing } from './sharing';

type Dependencies = NonNullable<Parameters<typeof startLanSharing>[1]>;

type Listener = Parameters<NonNullable<Dependencies['listen']>>[0];

const cleanup: (() => Promise<void>)[] = [];
const platform = Object.getOwnPropertyDescriptor(process, 'platform');
let certificate = '';
let privateKey = '';

beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), 'sharing-cert-'));

  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '2',
        '-subj',
        '/CN=visor.local',
        '-addext',
        'subjectAltName=DNS:visor.local',
        '-addext',
        'basicConstraints=critical,CA:FALSE',
        '-keyout',
        join(root, 'key.pem'),
        '-out',
        join(root, 'cert.pem'),
      ],
      { stdio: 'ignore' },
    );
    certificate = await readFile(join(root, 'cert.pem'), 'utf8');
    privateKey = await readFile(join(root, 'key.pem'), 'utf8');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) {
    await close();
  }

  if (platform) Object.defineProperty(process, 'platform', platform);
});

const flushMicrotasks = async () => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const onPlatform = (value: string) =>
  Object.defineProperty(process, 'platform', { ...platform, value });

const publisher = (output = true) => {
  let out: ReadableStreamDefaultController<Uint8Array> | undefined;
  let err: ReadableStreamDefaultController<Uint8Array> | undefined;
  let exit: (code: number) => void = () => {};
  let stopped = false;
  const kills: string[] = [];
  const encoder = new TextEncoder();

  const child = {
    stdout: new ReadableStream<Uint8Array>({
      start: (controller) => {
        out = controller;
      },
    }),
    stderr: new ReadableStream<Uint8Array>({
      start: (controller) => {
        err = controller;
      },
    }),
    exited: new Promise<number>((resolve) => {
      exit = resolve;
    }),
    kill: (signal: 'SIGTERM' | 'SIGKILL') => {
      kills.push(signal);
      finish(0);
    },
  };

  const finish = (code: number) => {
    if (!stopped) {
      stopped = true;
      out?.close();
      err?.close();
      exit(code);
    }
  };

  const send = (text: string) => out?.enqueue(encoder.encode(text));

  if (output) {
    send('Got a reply for record visor.local: Name now registered and active\n');
    send('Got a reply for service Visor._https._tcp.local.: Name now registered and active\n');
  }

  return { child, kills, finish, send };
};

type Recorded = {
  listener?: Listener;
  stops: number;
  staleStops: number;
  spawns: number;
  command: string[];
  requests: Request[];
};

const fixtureRoot = async () => {
  const root = await mkdtemp(join(tmpdir(), 'sharing-'));
  const certificateFile = join(root, 'certificate.pem');
  const privateKeyFile = join(root, 'key.pem');

  await chmod(root, 0o700);
  await writeFile(certificateFile, certificate, { mode: 0o600 });
  await writeFile(privateKeyFile, privateKey, { mode: 0o600 });
  cleanup.push(() => rm(root, { recursive: true, force: true }));

  return { root, certificateFile, privateKeyFile };
};

const fixtureDependencies = (
  address: string,
  child: ReturnType<typeof publisher>['child'],
  recorded: Recorded,
): Dependencies => ({
  interfaces: () => ({
    en0: [
      {
        address,
        family: 'IPv4',
        internal: false,
        netmask: '255.255.255.0',
        mac: '00:00:00:00:00:00',
        cidr: '10.0.1.7/24',
      },
    ],
  }),
  listen: (options) => {
    recorded.listener = options;

    return {
      stop: async () => {
        recorded.stops += 1;
      },
    };
  },
  stopStale: () => {
    recorded.staleStops += 1;
  },
  spawn: (args) => {
    recorded.spawns += 1;
    recorded.command = args;

    return child;
  },
  fetch: async (request, options) => {
    recorded.requests.push(request);
    expect(options.redirect).toBe('manual');

    return new Response('Password required', { status: 401 });
  },
});

const listenerRequest =
  (recorded: Recorded) =>
  (path = '/api/dashboard', init: RequestInit = {}) => {
    if (!recorded.listener) {
      throw new Error('Fixture listener not started');
    }

    return recorded.listener.fetch(
      new Request(`https://visor.local:3141${path}`, {
        ...init,
        headers: { host: 'visor.local:3141', ...Object.fromEntries(new Headers(init.headers)) },
      }),
    );
  };

const fixture = async () => {
  onPlatform('darwin');

  const { root, certificateFile, privateKeyFile } = await fixtureRoot();
  const p = publisher();
  const recorded: Recorded = { stops: 0, staleStops: 0, spawns: 0, command: [], requests: [] };

  const input = {
    root,
    certificateFile,
    privateKeyFile,
    privateOrigin: 'http://127.0.0.1:3141',
    hostname: 'visor.local',
    address: '10.0.1.7',
    passwordConfigured: true,
    assertOwner: async () => {},
  };

  const deps = fixtureDependencies(input.address, p.child, recorded);

  const start = async (overrides: Partial<typeof input> = {}, dependencies: Dependencies = {}) => {
    const sharing = await startLanSharing({ ...input, ...overrides }, { ...deps, ...dependencies });

    cleanup.push(sharing.close);

    return sharing;
  };

  return {
    input,
    deps,
    start,
    request: listenerRequest(recorded),
    requests: recorded.requests,
    p,
    state: () => ({
      listener: recorded.listener,
      stops: recorded.stops,
      staleStops: recorded.staleStops,
      spawns: recorded.spawns,
      command: recorded.command,
    }),
  };
};

it('requires a password and exclusive owner assertion before binding or publishing', async () => {
  const f = await fixture();

  await expect(f.start({ passwordConfigured: false })).rejects.toThrow('password');
  await expect(
    f.start({
      assertOwner: async () => {
        throw new Error('Not owner');
      },
    }),
  ).rejects.toThrow('Not owner');
  expect(f.state().listener).toBeUndefined();
  expect(f.state().spawns).toBe(0);
});

it('validates private origin, a specific assigned IPv4, and private TLS files before binding', async () => {
  const f = await fixture();

  for (const address of [
    '0.0.0.0',
    '127.0.0.1',
    '224.1.1.1',
    '255.255.255.255',
    '10.0.1.8',
    '::1',
  ]) {
    await expect(f.start({ address })).rejects.toThrow('IPv4');
  }

  for (const privateOrigin of [
    'http://localhost:3141',
    'https://127.0.0.1:3141',
    'http://127.0.0.1:3141/',
    'http://owner@127.0.0.1:3141',
  ]) {
    await expect(f.start({ privateOrigin })).rejects.toThrow('origin');
  }

  await chmod(f.input.privateKeyFile, 0o644);
  await expect(f.start()).rejects.toThrow('unsafe');
  expect(f.state().listener).toBeUndefined();
});

it('rejects wrong hostname, expired certificate, and mismatched private key without binding', async () => {
  const f = await fixture();

  await expect(
    startLanSharing({ ...f.input, hostname: 'different.local' }, f.deps),
  ).rejects.toThrow('certificate');
  setSystemTime(new Date(Date.now() + 7 * 86_400_000));

  try {
    await expect(f.start()).rejects.toThrow('certificate');
  } finally {
    setSystemTime();
  }

  const differentKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;

  await writeFile(f.input.privateKeyFile, differentKey.export({ type: 'pkcs8', format: 'pem' }));
  await expect(f.start()).rejects.toThrow('certificate');
  expect(f.state().listener).toBeUndefined();
});

it('binds only the selected interface on the private port, publishes fixed proxy arguments and closes only owned resources', async () => {
  const f = await fixture();
  const sharing = await f.start();

  expect(sharing.url).toBe('https://visor.local:3141');
  expect(sharing.status()).toBe('advertising');
  expect(f.state().listener).toMatchObject({
    hostname: '10.0.1.7',
    port: 3141,
    tls: { cert: certificate, key: privateKey },
  });
  expect(f.state().command).toEqual([
    '/usr/bin/dns-sd',
    '-P',
    'Visor',
    '_https._tcp',
    'local.',
    '3141',
    'visor.local',
    '10.0.1.7',
  ]);
  expect(f.state().staleStops).toBe(1);
  await sharing.close();
  await sharing.close();
  expect(f.state().stops).toBe(1);
  expect(f.p.kills).toEqual(['SIGTERM']);
  expect(sharing.status()).toBe('closed');
});

it('advertises when Bonjour renames the service because another Mac already shares', async () => {
  const f = await fixture();
  const p = publisher(false);

  p.send('Got a reply for record visor.local: Name now registered and active\n');
  p.send('Got a reply for service Visor (2)._https._tcp.local.: Name now registered and active\n');

  const sharing = await f.start({}, { spawn: () => p.child });

  expect(sharing.status()).toBe('advertising');
  await sharing.close();
});

it('serves on Linux without an mDNS publisher, since a proxy and local DNS name it', async () => {
  const f = await fixture();

  onPlatform('linux');

  const sharing = await f.start();

  expect(sharing.status()).toBe('advertising');
  expect(f.state().listener).toMatchObject({ hostname: '10.0.1.7', port: 3141 });
  expect(f.state().spawns).toBe(0);
  expect((await f.request()).status).toBe(401);
  await sharing.close();
  expect(sharing.status()).toBe('closed');
  onPlatform('win32');
  await expect(f.start()).rejects.toThrow('macOS or Linux');
});

it('does not manufacture authentication and never forwards spoofed host or client address headers', async () => {
  const f = await fixture();

  await f.start();

  const response = await f.request('/api/dashboard', {
    headers: {
      'x-forwarded-for': '127.0.0.1',
      forwarded: 'for=127.0.0.1',
      'x-forwarded-host': '127.0.0.1:3141',
      'x-real-ip': '127.0.0.1',
      'x-local-owner': 'yes',
    },
  });

  expect(response.status).toBe(401);
  expect(await response.text()).toBe('Password required');
  expect(f.requests[0]?.url).toBe('http://127.0.0.1:3141/api/dashboard');
  expect(Object.fromEntries(f.requests[0]?.headers ?? [])).toEqual({
    host: '127.0.0.1:3141',
    origin: 'http://127.0.0.1:3141',
    'sec-fetch-site': 'same-origin',
    'accept-encoding': 'identity',
    'x-visor-client': expect.stringMatching(/ unknown$/),
  });
});

it("tells the backend that a client takes a growing text's new part alone", async () => {
  const f = await fixture();

  await f.start();
  await f.request('/api/streams/one', { headers: PATCH_GROWTH_HEADERS });

  expect(wantsPatchGrowth(f.requests[0]?.headers ?? new Headers())).toBe(true);
});

it('compresses for the phone what the backend sends uncompressed, but never an event stream', async () => {
  const f = await fixture();
  const payload = JSON.stringify({ items: Array.from({ length: 200 }, (_, id) => ({ id })) });

  await f.start(
    {},
    {
      fetch: async (request) =>
        request.url.endsWith('/events')
          ? new Response('data: ready\n\n'.repeat(200), {
              headers: { 'Content-Type': 'text/event-stream', Vary: 'Accept-Encoding' },
            })
          : new Response(payload, { headers: { 'Content-Type': 'application/json' } }),
    },
  );

  const headers = { 'accept-encoding': 'zstd, br, gzip' };
  const compressed = await f.request('/api/dashboard', { headers });

  expect(compressed.headers.get('content-encoding')).toBe('zstd');
  expect(compressed.headers.get('vary')).toBe('Accept-Encoding');
  expect(zstdDecompressSync(await compressed.bytes()).toString()).toBe(payload);

  const stream = await f.request('/api/tickets/PROJ-1/events', { headers });

  expect(stream.headers.get('content-encoding')).toBeNull();
  expect(stream.headers.get('vary')).toBe('Accept-Encoding');
  expect(await stream.text()).toStartWith('data: ready');
});

it('preserves immutable image cache headers through LAN sharing', async () => {
  const f = await fixture();

  await f.start(
    {},
    {
      fetch: async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'private, max-age=31536000, immutable',
          },
        }),
    },
  );

  const response = await f.request('/api/tickets/PROJ-1/images/12/0');

  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/png');
  expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
});

it('retains real private-backend authentication without another application or database', async () => {
  const f = await fixture();

  const backend = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new Response('fixture backend', {
        status: request.headers.get('cookie') === 'session=fixture' ? 200 : 401,
      }),
  });

  cleanup.push(async () => {
    await backend.stop(true);
  });
  await f.start({ privateOrigin: `http://127.0.0.1:${backend.port}` }, { fetch });

  const handler = f.state().listener?.fetch;

  const request = (cookie?: string) =>
    new Request(`https://visor.local:${backend.port}/api/dashboard`, {
      headers: { host: `visor.local:${backend.port}`, ...(cookie ? { cookie } : {}) },
    });

  expect((await handler?.(request()))?.status).toBe(401);
  expect((await handler?.(request('session=fixture')))?.status).toBe(200);
});

it('keeps a client that offers HTTP/2 on HTTP/1.1', async () => {
  const f = await fixture();
  const served = Promise.withResolvers<ReturnType<typeof Bun.serve>>();

  await f.start(
    {},
    {
      listen: (options) => {
        const server = Bun.serve({ ...options, hostname: '127.0.0.1', port: 0 });

        served.resolve(server);

        return server;
      },
    },
  );

  const { port } = await served.promise;
  const agreed = Promise.withResolvers<string | false | null>();

  const socket = connect({
    host: '127.0.0.1',
    port,
    servername: 'visor.local',
    ca: certificate,
    ALPNProtocols: ['h2', 'http/1.1'],
  });

  cleanup.push(async () => {
    socket.destroy();
  });
  socket.once('error', agreed.reject);
  socket.once('secureConnect', () => agreed.resolve(socket.alpnProtocol));

  expect(await agreed.promise).not.toBe('h2');
});

it('rejects foreign Host, Origin, Fetch-Site and originless mutations before the backend', async () => {
  const f = await fixture();

  await f.start();

  const invalidHeaders: Record<string, string>[] = [
    { host: 'evil.local:3141' },
    { origin: 'https://evil.local:3141' },
    { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
  ];

  for (const headers of invalidHeaders) {
    expect((await f.request('/', { headers })).status).toBe(403);
  }

  expect((await f.request('/api/auth/sign-in', { method: 'POST' })).status).toBe(403);
  expect(f.requests).toHaveLength(0);
});

it("refuses a site Visor mirrors on another port, though the owner's cookie rides along", async () => {
  const f = await fixture();

  await f.start();

  const mirrored = {
    origin: 'https://visor.local:5173',
    'sec-fetch-site': 'same-site',
    cookie: 'session=fixture',
  };

  const attempts = [
    f.request('/api/dashboard', { headers: mirrored }),
    f.request('/api/chats', { method: 'POST', headers: mirrored, body: '{}' }),
  ];

  for (const response of await Promise.all(attempts)) expect(response.status).toBe(403);

  expect(f.requests).toHaveLength(0);
});

const askingByAddress =
  (f: Awaited<ReturnType<typeof fixture>>) =>
  (path: string, init: RequestInit = {}) =>
    f.state().listener?.fetch(
      new Request(`https://10.0.1.7:3141${path}`, {
        ...init,
        headers: { host: '10.0.1.7:3141', ...Object.fromEntries(new Headers(init.headers)) },
      }),
    );

it("lets a wall frame reach only the frame's page and API by the LAN address", async () => {
  const f = await fixture();
  const sharing = await f.start();

  const byAddress = askingByAddress(f);

  const own = { origin: 'https://10.0.1.7:3141', 'sec-fetch-site': 'same-origin' };

  expect((await byAddress('/frame/'))?.status).toBe(401);
  expect((await byAddress('/api/frame/stream', { headers: own }))?.status).toBe(401);

  expect(
    (await byAddress('/api/frame/pair', { method: 'POST', headers: own, body: '{}' }))?.status,
  ).toBe(401);

  expect(f.requests.map((request) => new URL(request.url).pathname)).toEqual([
    '/frame/',
    '/api/frame/stream',
    '/api/frame/pair',
  ]);
  expect(f.requests.at(-1)?.headers.get('origin')).toBe('http://127.0.0.1:3141');
  expect(f.requests.at(-1)?.headers.get('host')).toBe('127.0.0.1:3141');

  expect((await byAddress('/api/dashboard', { headers: own }))?.status).toBe(403);
  expect((await byAddress('/'))?.status).toBe(403);
  expect((await byAddress('/api/auth/sign-in', { method: 'POST', headers: own }))?.status).toBe(
    403,
  );
  expect(
    (
      await byAddress('/api/frame/pair', {
        method: 'POST',
        headers: { origin: 'https://evil.test' },
      })
    )?.status,
  ).toBe(403);
  expect(
    (await f.request('/api/frame/pair', { method: 'POST', headers: { origin: own.origin } }))
      .status,
  ).toBe(403);
  expect(f.requests).toHaveLength(3);

  const build = {
    [FRAME_APP_HEADER]: '0.1.0',
    [FRAME_BUILD_HEADER]: '1',
    [FRAME_SIGNER_HEADER]: 'a'.repeat(64),
    [FRAME_CA_HEADER]: 'b'.repeat(64),
  };

  await byAddress('/api/frame/stream', { headers: { ...own, ...build } });
  expect(Object.keys(build).map((name) => f.requests.at(-1)?.headers.get(name))).toEqual(
    Object.values(build),
  );
  await byAddress('/frame/', { headers: build });
  await f.request('/api/dashboard', { headers: build });

  for (const request of f.requests.slice(-2)) {
    expect(Object.keys(build).map((name) => request.headers.get(name))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  }

  await byAddress('/api/frame/authorities', { headers: own });
  expect(new URL(f.requests.at(-1)?.url ?? '').pathname).toBe('/api/frame/authorities');

  expect(sharing.url).toBe('https://visor.local:3141');
});

it('lets Home Assistant reach only its keyed voice route by the LAN address', async () => {
  const f = await fixture();

  await f.start();

  const byAddress = askingByAddress(f);

  expect(
    (await byAddress('/api/home-assistant/voice', { method: 'POST', body: '{}' }))?.status,
  ).toBe(401);
  expect(f.requests.map((request) => new URL(request.url).pathname)).toEqual([
    '/api/home-assistant/voice',
  ]);

  expect((await byAddress('/api/home-assistant/voice'))?.status).toBe(403);
  expect(
    (
      await byAddress('/api/home-assistant/voice', {
        method: 'POST',
        headers: { origin: 'https://evil.test' },
      })
    )?.status,
  ).toBe(403);
  expect(
    (await byAddress('/api/home-assistant/settings', { method: 'POST', body: '{}' }))?.status,
  ).toBe(403);
  expect(f.requests).toHaveLength(1);
});

it('opens pages linked from other sites but keeps their other requests out', async () => {
  const f = await fixture();

  await f.start();

  const page = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

  for (const site of ['same-site', 'cross-site']) {
    expect(
      (await f.request('/development', { headers: { ...page, 'sec-fetch-site': site } })).status,
    ).not.toBe(403);
  }

  expect(
    (
      await f.request('/chat', {
        headers: { ...page, 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-site' },
      })
    ).status,
  ).not.toBe(403);

  const refused = [
    f.request('/', {
      headers: { ...page, 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' },
    }),
    f.request('/api/dashboard', {
      headers: {
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'sec-fetch-site': 'same-site',
      },
    }),
    f.request('/api/auth/sign-out', {
      method: 'POST',
      headers: { ...page, 'sec-fetch-site': 'cross-site' },
    }),
    f.request('/api/jira/assigned', { headers: { ...page, 'sec-fetch-site': 'cross-site' } }),
    f.request('/api/events', {
      headers: { ...page, 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-site' },
    }),
  ];

  for (const response of await Promise.all(refused)) expect(response.status).toBe(403);

  expect(f.requests.map((request) => new URL(request.url).pathname)).toEqual([
    '/development',
    '/development',
    '/chat',
  ]);
});

it("passes a diagram's cross-site load of the Mermaid script, and no other cross-site read", async () => {
  const f = await fixture();

  await f.start();

  const script = { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'script' };

  expect((await f.request(MERMAID_SCRIPT_PATH, { headers: script })).status).not.toBe(403);

  const refused = [
    f.request('/api/dashboard', { headers: script }),
    f.request(`${MERMAID_SCRIPT_PATH}.map`, { headers: script }),
    f.request(MERMAID_SCRIPT_PATH, { method: 'POST', headers: script }),
  ];

  for (const response of await Promise.all(refused)) expect(response.status).toBe(403);

  expect(f.requests.map((request) => new URL(request.url).pathname)).toEqual([MERMAID_SCRIPT_PATH]);
});

it("passes Home Assistant's voice key through only on its originless voice route", async () => {
  const f = await fixture();

  await f.start();

  const key = { authorization: 'Bearer vsv_fixture' };

  await f.request('/api/home-assistant/voice', { method: 'POST', headers: key, body: '{}' });

  expect(f.requests[0]?.headers.get('authorization')).toBe('Bearer vsv_fixture');

  const refused = [
    f.request('/api/home-assistant/voice', {
      method: 'POST',
      headers: { ...key, origin: 'https://evil.local:3141' },
    }),
    f.request('/api/home-assistant/voice', {
      method: 'POST',
      headers: { ...key, 'sec-fetch-site': 'cross-site' },
    }),
    f.request('/api/dashboard', { method: 'POST', headers: key }),
  ];

  for (const response of await Promise.all(refused)) expect(response.status).toBe(403);

  await f.request('/api/dashboard', { headers: key });

  expect(f.requests).toHaveLength(2);
  expect(f.requests[1]?.headers.get('authorization')).toBeNull();

  expect(f.state().listener?.idleTimeout).toBe(120);
});

it('waits for as long as it takes to start a chat, run a cron or change a VM, and for nothing else', async () => {
  const f = await fixture();
  const waits: (false | undefined)[] = [];
  const unlimited: string[] = [];

  await f.start(
    {},
    {
      fetch: async (_request, { timeout }) => {
        waits.push(timeout);

        return Response.json({});
      },
    },
  );

  const ask = (path: string, method: string) =>
    f.state().listener?.fetch(
      new Request(`https://visor.local:3141${path}`, {
        method,
        headers: { host: 'visor.local:3141', origin: 'https://visor.local:3141' },
      }),
      {
        timeout: (request, seconds) =>
          unlimited.push(`${new URL(request.url).pathname} ${seconds}`),
      },
    );

  await ask('/api/chats', 'POST');
  await ask('/api/vms/rebuild', 'POST');
  await ask('/api/vms/remove', 'POST');
  await ask('/api/vms/bring-back', 'POST');
  await ask('/api/crons/cron-one/run', 'POST');
  await ask('/api/storage/archived/remove', 'POST');
  await ask('/api/chats', 'GET');
  await ask('/api/vms', 'GET');
  await ask('/api/vmsomething', 'POST');
  await ask('/api/crons/cron-one/edit', 'POST');

  expect(unlimited).toEqual([
    '/api/chats 0',
    '/api/vms/rebuild 0',
    '/api/vms/remove 0',
    '/api/vms/bring-back 0',
    '/api/crons/cron-one/run 0',
    '/api/storage/archived/remove 0',
  ]);
  expect(waits).toEqual([
    false,
    false,
    false,
    false,
    false,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

it("passes Homepage's widget key through only on its status route", async () => {
  const f = await fixture();

  await f.start();

  const key = { authorization: 'Bearer vsh_fixture' };

  await f.request('/api/homepage/status', { headers: key });
  await f.request('/api/homepage/status', { method: 'POST', headers: key });
  await f.request('/api/homepage', { headers: key });

  expect(f.requests.map((request) => request.headers.get('authorization'))).toEqual([
    'Bearer vsh_fixture',
    null,
  ]);
});

it("passes an MCP client's token through to the MCP route's POST only, never from a page", async () => {
  const f = await fixture();

  const route = createMcpRoute(
    { fetch: async (_request, identity) => Response.json(identity.kind) },
    {
      origin: f.input.privateOrigin,
      tokens: {
        identify: async (token) =>
          token === 'vmcp_fixture'
            ? { kind: 'chat', conversationId: 7 as ConversationId, tier: 'read' }
            : undefined,
      },
    },
  );

  const forwarded: Request[] = [];

  await f.start(
    {},
    {
      fetch: async (request) => {
        forwarded.push(request);

        return route.fetch(request, { address: '127.0.0.1' });
      },
    },
  );

  const key = { authorization: 'Bearer vmcp_fixture' };
  const answered = await f.request(AGENT_MCP_PATH, { method: 'POST', headers: key, body: '{}' });

  expect(answered.status).toBe(200);
  expect(await answered.json()).toBe('chat');

  const refused = [
    f.request(AGENT_MCP_PATH, {
      method: 'POST',
      headers: { ...key, origin: 'https://evil.local:3141' },
    }),
    f.request(AGENT_MCP_PATH, {
      method: 'POST',
      headers: { ...key, 'sec-fetch-site': 'cross-site' },
    }),
  ];

  for (const response of await Promise.all(refused)) expect(response.status).toBe(403);

  // A 2025 client's GET for a stream goes on without the token, and is turned down as it would be
  // with it, not asked for one.
  const stream = await f.request(AGENT_MCP_PATH, { headers: key });

  expect(stream.status).toBe(405);
  expect(forwarded.map((request) => request.headers.get('authorization'))).toEqual([
    'Bearer vmcp_fixture',
    null,
  ]);
});

it("serves an MCP client of today's spec at the shared address", async () => {
  const f = await fixture();
  const { mcp, tokens } = openAgentMcp(async () => [tool('todos', answers('ok'))]);
  const { token } = await tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const route = createMcpRoute(mcp, { origin: f.input.privateOrigin, tokens });

  cleanup.push(closeAgentMcp);
  await f.start({}, { fetch: async (request) => route.fetch(request, { address: '127.0.0.1' }) });

  const client = new Client(
    { name: 'test', version: '1' },
    { versionNegotiation: { mode: 'auto' } },
  );

  await client.connect(
    new StreamableHTTPClientTransport(new URL(`https://visor.local:3141${AGENT_MCP_PATH}`), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      fetch: async (input, init) => f.request(new URL(input).pathname, init),
    }),
  );
  cleanup.push(() => client.close());

  expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28');
  expect(await client.callTool({ name: 'todos', arguments: { count: 1 } })).toMatchObject({
    content: [{ text: 'ok' }],
  });
});

it('names the client it passes along, unknown when it has no address, and never forwards a name the client sent', async () => {
  const f = await fixture();

  await f.start();

  const server = { requestIP: () => ({ address: '10.0.5.40' }) };

  await f.state().listener?.fetch(
    new Request('https://visor.local:3141/api/dashboard', {
      headers: { host: 'visor.local:3141', 'x-visor-client': '10.0.0.1' },
    }),
    server,
  );
  await f.request('/api/dashboard', { headers: { 'x-visor-client': '10.0.0.1' } });

  expect(f.requests.map((request) => sharingClient(request.headers))).toEqual([
    '10.0.5.40',
    'unknown',
  ]);
});

it("passes another instance's notification key through, with or without a proxy's Origin", async () => {
  const f = await fixture();

  await f.start();

  const key = { authorization: 'Bearer pdn_fixture' };

  await f.request('/api/push/relay', { method: 'POST', headers: key, body: '{}' });
  await f.request('/api/push/relay', {
    method: 'POST',
    headers: { ...key, origin: 'https://visor.local:3141' },
    body: '{}',
  });

  expect(f.requests.map((request) => request.headers.get('authorization'))).toEqual([
    'Bearer pdn_fixture',
    'Bearer pdn_fixture',
  ]);
});

const LINK_SIGNED = Object.fromEntries(LINK_SIGNED_HEADERS.map((name) => [name, `sent ${name}`]));

it('passes on what signs a linked instance’s call, and opens a linked sign-in in a same-site frame', async () => {
  const f = await fixture();

  await f.start();

  const paths = ['/api/link/peer/accept', '/api/link/peer/sync', '/api/link/peer/claim'];

  for (const path of paths) {
    await f.request(path, { method: 'POST', headers: LINK_SIGNED, body: '{}' });
  }

  for (const name of LINK_SIGNED_HEADERS) {
    expect(f.requests.map((request) => request.headers.get(name))).toEqual(
      paths.map(() => `sent ${name}`),
    );
  }

  const framed = {
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'iframe',
    'sec-fetch-site': 'same-site',
  };

  expect(
    (await f.request(`/api/auth/linked?claim=${'c'.repeat(43)}`, { headers: framed })).status,
  ).not.toBe(403);
  expect((await f.request('/api/dashboard', { headers: framed })).status).toBe(403);
});

const linkedBackendService = () => {
  const self = 'https://visor-tower.example.test';
  const peer = 'https://pi-mac.example.test';
  const backend = { bootId: 'fixture-boot', available: true, restarting: false };

  const links = savedLinks([
    { url: self, name: 'Tower' },
    { url: peer, name: 'Mac' },
  ]);

  const service = createLinkService({
    ...quietLinkParts,
    row: createMemorySecretRows({ link: links.row(self) })('link'),
    fields: {},
    own: async () => ({ name: 'Tower' }),
    setInstances: async () => {},
    backendRestart: { status: () => backend, request: () => ({ ...backend, restarting: true }) },
    fetch: Object.assign(async () => new Response(null, { status: 503 }), {
      preconnect: () => {},
    }),
  });

  const signed = (path: string, body: string) => signedPost(links.signer(peer), self, path, body);

  const forged = (path: string, body: string) =>
    signedPost({ ...savedLinks([{ url: peer, name: 'Mac' }]).signer(peer) }, self, path, body);

  return { service, backend, signed, forged };
};

const EXTENSION_PATHS = [
  LINK_EXTENSION_CONVERSATIONS,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CONTROL_LIST,
  LINK_EXTENSION_CONTROL_EXECUTE,
];

it('forwards linked extension credentials with and without a reverse proxy Origin', async () => {
  const f = await fixture();

  await f.start();

  const signed = LINK_SIGNED;

  for (const path of EXTENSION_PATHS) {
    for (const headers of [signed, { ...signed, origin: 'https://visor.local:3141' }]) {
      await f.request(path, { method: 'POST', headers, body: '{}' });
    }
  }

  expect(f.requests).toHaveLength(EXTENSION_PATHS.length * 2);

  for (const request of f.requests) {
    for (const name of LINK_SIGNED_HEADERS) expect(request.headers.get(name)).toBe(`sent ${name}`);

    expect(request.headers.get('origin')).toBe('http://127.0.0.1:3141');
  }
});

it('keeps linked extension forwarding limited to exact routes, methods and trusted origins', async () => {
  const f = await fixture();

  await f.start();

  const signed = LINK_SIGNED;

  for (const path of EXTENSION_PATHS) {
    for (const headers of [
      { ...signed, origin: 'https://evil.example.test' },
      { ...signed, origin: 'null' },
      { ...signed, origin: `chrome-extension://${'a'.repeat(32)}` },
      { ...signed, 'sec-fetch-site': 'cross-site' },
    ]) {
      expect((await f.request(path, { method: 'POST', headers, body: '{}' })).status).toBe(403);
    }
  }

  expect(f.requests).toHaveLength(0);

  for (const path of [
    '/api/link/browser-extension/unknown',
    `${LINK_EXTENSION_CONVERSATIONS}/extra`,
    '/api/browser-extension/client/conversations',
  ]) {
    expect((await f.request(path, { method: 'POST', headers: signed, body: '{}' })).status).toBe(
      403,
    );
    await f.request(path, {
      method: 'POST',
      headers: { ...signed, origin: 'https://visor.local:3141' },
      body: '{}',
    });
  }

  for (const path of EXTENSION_PATHS) {
    await f.request(path, { headers: signed });
  }

  expect(f.requests).toHaveLength(3 + EXTENSION_PATHS.length);

  for (const request of f.requests) {
    for (const name of LINK_SIGNED_HEADERS) expect(request.headers.get(name)).toBeNull();
  }
});

it('lists remote conversations through LAN sharing with real linked authentication and no desktop receiver', async () => {
  const f = await fixture();
  const { service, signed, forged } = linkedBackendService();

  await service.start();
  cleanup.push(async () => service.close());

  const extension = createBrowserExtension({
    origin: 'http://127.0.0.1:3141',
    row: createMemorySecretRows()('browser-extension'),
    settings: async () => settingsFixture.settings,
    conversations: async () => ({ tickets: [generalTicket], chats: [] }),
    instanceStatus: async () => ({}),
    link: service,
  });

  cleanup.push(async () => extension.close());

  const routes = new Hono().route(
    '/api/link/browser-extension',
    createExtensionLinkedRoutes(extension, service),
  );

  await f.start({}, { fetch: async (request) => routes.fetch(request) });

  for (const origin of [{}, { origin: 'https://visor.local:3141' }] as Record<string, string>[]) {
    const response = await f.request(LINK_EXTENSION_CONVERSATIONS, {
      method: 'POST',
      headers: {
        ...signed(LINK_EXTENSION_CONVERSATIONS, '{}'),
        ...origin,
        'content-type': 'application/json',
      },
      body: '{}',
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      conversations: [{ key: generalTicket.key, title: generalTicket.summary }],
    });
  }

  for (const headers of [
    {},
    forged(LINK_EXTENSION_CONVERSATIONS, '{}'),
    {
      ...signed(LINK_EXTENSION_CONVERSATIONS, '{}'),
      [LINK_INSTANCE_HEADER]: 'https://stranger.example.test',
    },
  ]) {
    const response = await f.request(LINK_EXTENSION_CONVERSATIONS, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: '{}',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unknown linked instance.' });
  }
});

const linkedBackendFixture = async () => {
  const f = await fixture();
  const { service, backend, signed, forged } = linkedBackendService();

  await service.start();
  cleanup.push(async () => service.close());
  await f.start(
    {},
    {
      fetch: async (request) => {
        f.requests.push(request);

        const { pathname } = new URL(request.url);
        const body = new Uint8Array(await request.arrayBuffer());

        const caller =
          pathname === LINK_BACKEND_PATH &&
          request.method === 'POST' &&
          service.claimed(request.headers) &&
          service.verified({ method: 'POST', path: pathname, headers: request.headers, body });

        const status = caller
          ? await service.backendFor(parseBackendAction(JSON.parse(new TextDecoder().decode(body))))
          : undefined;

        return Response.json(status ?? { error: 'Unknown linked instance.' }, {
          status: status ? 200 : 401,
        });
      },
    },
  );

  const backendInput = { method: 'POST', body: JSON.stringify({ action: 'status' }) };

  return {
    ...f,
    backend,
    backendInput,
    signed: () => signed(LINK_BACKEND_PATH, backendInput.body),
    forged: () => forged(LINK_BACKEND_PATH, backendInput.body),
  };
};

it('forwards linked backend credentials and returns the authenticated backend status', async () => {
  const f = await linkedBackendFixture();
  const signed = f.signed();
  const response = await f.request(LINK_BACKEND_PATH, { ...f.backendInput, headers: signed });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(f.backend);

  for (const name of LINK_SIGNED_HEADERS) {
    expect(f.requests[0]?.headers.get(name)).toBe(signed[name as keyof typeof signed]);
  }
});

it("rejects linked backend status requests a member didn't sign", async () => {
  const f = await linkedBackendFixture();

  for (const headers of [
    {},
    f.forged(),
    { ...f.signed(), [LINK_INSTANCE_HEADER]: 'https://stranger.example.test' },
  ]) {
    expect((await f.request(LINK_BACKEND_PATH, { ...f.backendInput, headers })).status).toBe(401);
  }
});

it('strips linked backend credentials from other methods and unrelated routes', async () => {
  const f = await linkedBackendFixture();

  for (const path of [LINK_BACKEND_PATH, '/api/dashboard']) {
    expect((await f.request(path, { headers: f.signed() })).status).toBe(401);

    for (const name of LINK_SIGNED_HEADERS) expect(f.requests.at(-1)?.headers.get(name)).toBeNull();
  }
});

it('rejects a foreign-origin backend control request before forwarding its credentials', async () => {
  const f = await linkedBackendFixture();
  const forwarded = f.requests.length;

  expect(
    (
      await f.request(LINK_BACKEND_PATH, {
        ...f.backendInput,
        headers: { ...f.signed(), origin: 'https://evil.example.test' },
      })
    ).status,
  ).toBe(403);
  expect(f.requests).toHaveLength(forwarded);
});

it('blocks private launch and handoff paths, including encoded-path bypasses', async () => {
  const f = await fixture();

  await f.start();

  for (const path of [
    '/api/auth/local-launch',
    '/api/auth/local-launch/complete',
    '/api/auth/local-trust/revoke',
    '/api/auth/%6cocal-launch',
    '/api%2fauth/local-launch',
    '/api/auth/%256cocal-launch',
    '/api/auth/LOCAL-LAUNCH',
    '/api/auth/local-launch;foo',
    '/api/auth//local-launch',
    '/api/auth/private-handoff',
    '/api/local-backend/claim',
  ]) {
    expect((await f.request(path)).status).toBe(403);
  }

  expect(f.requests).toHaveLength(0);
});

it('preserves password sign-in bodies and session cookies, enforcing Secure on public cookies', async () => {
  const f = await fixture();
  let body = '';

  await f.start(
    {},
    {
      fetch: async (request) => {
        body = await request.text();
        expect(request.headers.get('cookie')).toBe('session=existing');

        return new Response('signed in', {
          headers: [
            ['set-cookie', 'session=new; HttpOnly; SameSite=Strict; Path=/'],
            ['set-cookie', 'other=ok; Secure; Path=/'],
          ],
        });
      },
    },
  );

  const response = await f.request('/api/auth/sign-in', {
    method: 'POST',
    body: '{"password":"fixture"}',
    headers: {
      origin: 'https://visor.local:3141',
      cookie: 'session=existing',
      'content-type': 'application/json',
    },
  });

  expect(body).toBe('{"password":"fixture"}');
  expect(response.headers.getSetCookie()).toEqual([
    'session=new; HttpOnly; SameSite=Strict; Path=/; Secure',
    'other=ok; Secure; Path=/',
  ]);
});

it('prefixes auth cookies with __Secure- and drops unprefixed auth cookies on the sharing origin', async () => {
  const f = await fixture();
  const seenCookies: (string | null)[] = [];

  await f.start(
    {},
    {
      fetch: async (request) => {
        seenCookies.push(request.headers.get('cookie'));

        return new Response('ok', {
          headers: [
            ['set-cookie', 'visor.state=signed; HttpOnly; SameSite=Lax; Path=/'],
            ['set-cookie', '__Secure-visor.session_token=already; HttpOnly; Secure; Path=/'],
            ['set-cookie', 'visor_frame=paired; Path=/'],
          ],
        });
      },
    },
  );

  const response = await f.request('/api/auth/oidc/callback', {
    headers: {
      cookie:
        'visor.state=planted-over-http; __Secure-visor.state=from-https; visor.session_token=forged; visor_frame=paired',
    },
  });

  expect(response.headers.getSetCookie()).toEqual([
    '__Secure-visor.state=signed; HttpOnly; SameSite=Lax; Path=/; Secure',
    '__Secure-visor.session_token=already; HttpOnly; Secure; Path=/',
    'visor_frame=paired; Path=/; Secure',
  ]);
  expect(seenCookies[0]).toBe('visor.state=from-https; visor_frame=paired');

  await f.request('/api/auth/oidc/callback', {
    headers: { cookie: 'visor.state=planted-over-http' },
  });

  expect(seenCookies[1]).toBeNull();

  await f.request('/api/auth/oidc/callback', {
    headers: { cookie: '\u00A0__Secure-visor.state=planted-over-http; visor_frame=paired' },
  });

  expect(seenCookies[2]).toBe('visor_frame=paired');
});

it('never follows redirects and rebases only exact private origins', async () => {
  const f = await fixture();
  let location = 'http://127.0.0.1:3141/login?next=ok';

  await f.start(
    {},
    {
      fetch: async (_request, options) => {
        expect(options.redirect).toBe('manual');

        return new Response(null, { status: 302, headers: { location } });
      },
    },
  );

  expect((await f.request()).headers.get('location')).toBe(
    'https://visor.local:3141/login?next=ok',
  );

  for (const target of [
    'https://other.example/path',
    'http://127.0.0.1:31410/path',
    '/login',
    '//other.example/path',
  ]) {
    location = target;
    expect((await f.request()).headers.get('location')).toBe(target);
  }
});

it('streams SSE without buffering and forwards request aborts and body cancellation', async () => {
  const f = await fixture();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  let cancelled = false;
  let signal: AbortSignal | undefined;
  const controller = new AbortController();

  await f.start(
    {},
    {
      fetch: async (request) => {
        signal = request.signal;

        return new Response(
          new ReadableStream<Uint8Array>({
            start: (value) => {
              stream = value;
            },
            cancel: () => {
              cancelled = true;
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        );
      },
    },
  );

  const response = await f.request('/api/events', { signal: controller.signal });
  const reader = response.body?.getReader();

  stream?.enqueue(new TextEncoder().encode('data: fixture\n\n'));
  expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('data: fixture\n\n');
  controller.abort();
  expect(signal?.aborted).toBe(true);
  await reader?.cancel();
  expect(cancelled).toBe(true);
});

it('rolls back only the sharing listener on publisher spawn failure, timeout or incomplete registration', async () => {
  for (const mode of ['spawn', 'timeout', 'partial', 'error']) {
    const f = await fixture();
    const p = publisher(false);

    if (mode === 'partial') {
      p.send('Got a reply for service Visor._https._tcp.local.: Name now registered and active\n');
    }

    if (mode === 'error') {
      p.send('Got a reply for record visor.local: Error -65548\n');
    }

    const waits = mode === 'timeout' || mode === 'partial';
    const spawned = Promise.withResolvers<void>();

    if (waits) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      const starting = f.start(
        {},
        {
          spawn: () => {
            spawned.resolve();

            if (mode === 'spawn') {
              throw new Error('Spawn fixture failure');
            }

            return p.child;
          },
        },
      );

      if (waits) {
        await spawned.promise;
        // oxlint-disable-next-line visor/comments -- the fake clock fires before Bun reads the stream
        // Read the partial line first, so a half registration taken as ready fails the test.
        await flushMicrotasks();
        vi.runOnlyPendingTimers();
      }

      await expect(starting).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }

    expect(f.state().stops).toBe(1);

    if (mode !== 'spawn') {
      expect(p.kills).toEqual(['SIGTERM']);
    }
  }
});

it('preserves the original startup error when rollback completes', async () => {
  const f = await fixture();
  const startupError = new Error('Publisher startup fixture failure');

  const error: unknown = await f
    .start(
      {},
      {
        spawn: () => {
          throw startupError;
        },
      },
    )
    .catch((error: unknown) => error);

  expect(error).toBe(startupError);
  expect(f.state().stops).toBe(1);
});

it('retains the sharing handle when startup rollback cannot stop the TLS listener', async () => {
  const f = await fixture();
  let stopFails = true;
  let stops = 0;

  const error: unknown = await f
    .start(
      {},
      {
        listen: () => ({
          stop: async () => {
            stops += 1;

            if (stopFails) {
              throw new Error('Private listener fixture failure');
            }
          },
        }),
        spawn: () => {
          throw new Error('Publisher startup fixture failure');
        },
      },
    )
    .catch((error: unknown) => error);

  expect(error).toBeInstanceOf(LanSharingCleanupError);

  if (!(error instanceof LanSharingCleanupError)) {
    throw new Error('Expected retained sharing resources');
  }

  expect(error.message).not.toContain('Private listener');
  expect(error.resource.url).toBe('https://visor.local:3141');
  expect(error.resource.status()).toBe('failed');
  expect(stops).toBe(1);
  await expect(error.resource.close()).rejects.toThrow('could not close safely');
  expect(error.resource.status()).toBe('failed');
  stopFails = false;
  await error.resource.close();
  await error.resource.close();
  expect(stops).toBe(3);
});

it('retains the sharing handle when publisher rollback fails and retries only unfinished cleanup', async () => {
  const f = await fixture();
  const p = publisher(false);
  let killFails = true;

  p.send('Got a reply for record visor.local: Error -65548\n');

  const error: unknown = await f
    .start(
      {},
      {
        spawn: () => ({
          ...p.child,
          kill: (signal) => {
            if (killFails) {
              throw new Error('Private publisher fixture failure');
            }

            p.child.kill(signal);
          },
        }),
      },
    )
    .catch((error: unknown) => error);

  expect(error).toBeInstanceOf(LanSharingCleanupError);

  if (!(error instanceof LanSharingCleanupError)) {
    throw new Error('Expected retained sharing resources');
  }

  expect(error.message).not.toContain('Private publisher');
  expect(error.resource.status()).toBe('failed');
  expect(f.state().stops).toBe(1);
  expect((await f.request()).status).toBe(503);
  await expect(error.resource.close()).rejects.toThrow('could not close safely');
  killFails = false;
  await error.resource.close();
  await error.resource.close();
  expect(p.kills).toEqual(['SIGTERM']);
  expect(f.state().stops).toBe(1);
});

it('does not publish if the TLS bind fails and reports upstream transport failure without leaking details', async () => {
  const f = await fixture();

  await expect(
    f.start(
      {},
      {
        listen: () => {
          throw new Error('Bind fixture failure');
        },
      },
    ),
  ).rejects.toThrow('Bind fixture failure');
  expect(f.state().spawns).toBe(0);
  await f.start(
    {},
    {
      fetch: async () => {
        throw new Error('Private secret fixture');
      },
    },
  );

  const response = await f.request();

  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain('Private secret');
});

it('fails closed if the owned publisher dies after readiness', async () => {
  const f = await fixture();
  const sharing = await f.start();

  f.p.finish(1);
  await f.p.child.exited;
  expect(sharing.status()).toBe('failed');
  expect(f.state().stops).toBe(1);
  expect((await f.request()).status).toBe(503);
});

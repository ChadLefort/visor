import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';

import { openMirror } from './mirror';
import type { SiteHost, SiteOrigins } from './mirror';
import { createSiteTickets } from './tickets';

type Seen = { url: string; method: string; headers: Headers; body: string };

const seen: Seen[] = [];

const site = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request, bun) => {
    if (
      bun.upgrade(request, { data: undefined, headers: { 'Sec-WebSocket-Protocol': 'vite-hmr' } })
    ) {
      return undefined;
    }

    seen.push({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: await request.text(),
    });

    if (new URL(request.url).pathname === '/plain') return new Response('plain');

    return new Response('ok', {
      status: 303,
      headers: [
        ['location', `${new URL(request.url).origin}/board?tab=1`],
        ['set-cookie', 'session=chell; Domain=localhost; Path=/; HttpOnly'],
        ['set-cookie', 'visor.session_token=forged; Path=/'],
        ['set-cookie', '__Secure-visor.session_token=forged; Path=/; Secure'],
      ],
    });
  },
  websocket: {
    message: (socket, message) => {
      socket.send(`echo ${String(message)}`);
    },
  },
});

const HERE: SiteHost = { address: '127.0.0.1', hostname: '127.0.0.1' };
const localUrl = `http://localhost:${site.port}/`;

const tickets = createSiteTickets();
let origins: SiteOrigins = { mirrors: new Map(), locals: new Map() };
const signing = { tickets, origins: () => origins };
const mirror = openMirror(HERE, { id: 'board', port: site.port ?? 0, localUrl }, signing);
const { origin } = mirror;

const other = openMirror(HERE, { id: 'other', port: site.port ?? 0, localUrl }, signing);

origins = {
  mirrors: new Map([[`http://localhost:${site.port}`, origin]]),
  locals: new Map([[origin, `http://localhost:${site.port}`]]),
};

afterAll(async () => {
  await mirror.stop();
  await other.stop();
  await site.stop(true);
});

const visit = (address: string, cookie = '') =>
  fetch(address, { redirect: 'manual', headers: cookie ? { cookie } : {} });

const signIn = async (address = mirror.address()) => {
  const response = await visit(address);

  return response.headers.get('set-cookie')?.split(';')[0] ?? '';
};

const SESSION = await signIn();

const open = (path: string, init: RequestInit = {}) =>
  fetch(`${origin}${path}`, {
    redirect: 'manual',
    ...init,
    headers: { cookie: SESSION, ...Object.fromEntries(new Headers(init.headers)) },
  });

test("on this computer a mirror never takes the dev server's own port", () => {
  expect(new URL(mirror.address()).port).not.toBe(String(site.port));
});

test("a device without the site's session is refused, even with Visor's, and the site never hears of it", async () => {
  seen.length = 0;

  const response = await visit(`${origin}/`, 'theme=dark; visor.session_token=owner');

  expect(response.status).toBe(401);
  expect(seen).toEqual([]);
});

test('a ticket signs a device in once, then leaves the address', async () => {
  seen.length = 0;

  const address = mirror.address();
  const response = await visit(address);

  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(`${origin}/`);
  expect(response.headers.get('set-cookie')).toMatch(
    /^visor\.site=[^;]+; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax$/,
  );
  expect((await visit(address)).status).toBe(401);
  expect(seen).toEqual([]);
});

test('an address carrying two tickets is turned away without spending either', async () => {
  seen.length = 0;

  const fresh = new URL(mirror.address());
  const older = new URL(mirror.address());

  fresh.search += `&${older.search.slice(1)}`;

  const response = await visit(fresh.href);

  expect(response.status).toBe(400);
  expect(response.headers.get('set-cookie')).toBeNull();
  expect((await visit(older.href)).status).toBe(303);
  expect(seen).toEqual([]);
});

test("a site's ticket doesn't open another site, but the session it gives opens them all", async () => {
  const elsewhere = new URL(other.address());

  expect((await visit(`${origin}/${elsewhere.search}`)).status).toBe(401);
  expect((await visit(`${other.origin}/plain`, SESSION)).status).toBe(200);
});

test('only a preflight from one of the sites goes through without the session, and without cookies', async () => {
  seen.length = 0;

  const preflight = (from: string) =>
    fetch(`${other.origin}/plain`, {
      method: 'OPTIONS',
      headers: { origin: from, 'access-control-request-method': 'POST', cookie: 'theme=dark' },
    });

  expect((await preflight('https://example.com')).status).toBe(401);
  expect((await fetch(`${other.origin}/plain`, { method: 'OPTIONS' })).status).toBe(401);
  expect(seen).toEqual([]);
  expect((await preflight(origin)).status).toBe(200);
  expect(seen).toHaveLength(1);
  expect(seen[0]?.headers.get('cookie')).toBeNull();
  expect(seen[0]?.headers.get('origin')).toBe(`http://localhost:${site.port}`);
});

test('a used ticket on a signed-in device just leaves the address', async () => {
  const address = mirror.address();

  await visit(address);

  const response = await visit(address, SESSION);

  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(`${origin}/`);
  expect(response.headers.get('set-cookie')).toBeNull();
});

test("a request reaches the site with its own cookies and headers, and none of Visor's", async () => {
  seen.length = 0;

  await open('/orders?page=2', {
    headers: {
      cookie: `${SESSION}; theme=dark; __Secure-visor.session_token=owner; visor.session_token=owner; visor_frame=paired`,
      'user-agent': 'Desktop Safari',
      authorization: 'Bearer site-token',
    },
  });

  const [request] = seen;

  expect(request?.url).toBe(`${localUrl}orders?page=2`);
  expect(request?.headers.get('host')).toBe(`localhost:${site.port}`);
  expect(request?.headers.get('cookie')).toBe('theme=dark');
  expect(request?.headers.get('user-agent')).toBe('Desktop Safari');
  expect(request?.headers.get('authorization')).toBe('Bearer site-token');
});

test('a form post keeps its body and reads as from the site itself', async () => {
  seen.length = 0;

  await open('/login', {
    method: 'POST',
    body: 'subject=chell',
    headers: { origin, referer: `${origin}/login` },
  });

  expect(seen[0]).toMatchObject({ method: 'POST', body: 'subject=chell' });
  expect(seen[0]?.headers.get('origin')).toBe(`http://localhost:${site.port}`);
  expect(seen[0]?.headers.get('referer')).toBe(`${localUrl}login`);
});

test("the site's redirects stay on the mirror, and it can't set Visor's cookies", async () => {
  const response = await open('/');

  expect(response.headers.get('location')).toBe(`${origin}/board?tab=1`);
  expect(response.headers.getSetCookie()).toEqual(['session=chell; Path=/; HttpOnly']);
});

test("a page that doesn't redirect gets no address to go to", async () => {
  const response = await open('/plain');

  expect(await response.text()).toBe('plain');
  expect(response.headers.get('location')).toBeNull();
});

test('live reload carries both ways, with the protocol the page asked for', async () => {
  const socket = new WebSocket(origin.replace(/^http/, 'ws'), {
    headers: { cookie: SESSION, origin },
    protocols: ['vite-hmr'],
  } as unknown as string[]);

  const reply = new Promise<string>((resolve) => {
    socket.addEventListener('message', (event) => resolve(String(event.data)));
  });

  socket.addEventListener('open', () => socket.send('ping'));

  expect(await reply).toBe('echo ping');
  expect(socket.protocol).toBe('vite-hmr');
  socket.close();
});

test("a page that isn't one of the sites can't open a live connection, even with the session", async () => {
  for (const from of ['https://example.com', undefined]) {
    const response = await fetch(origin, {
      headers: {
        cookie: SESSION,
        upgrade: 'websocket',
        connection: 'Upgrade',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...(from ? { origin: from } : {}),
      },
    });

    expect(response.status).toBe(403);
  }
});

test('a ticket on a deeper page signs in there, keeping the rest of its query', async () => {
  const address = new URL(mirror.address());

  address.pathname = '/orders';
  address.searchParams.append('page', '2');

  const response = await visit(address.href);

  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(`${origin}/orders?page=2`);
});

test('each request is logged by its path and status, never its ticket or cookies', async () => {
  const records: LogRecord[] = [];
  const logging = getConfig();

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'sites', 'mirror'], sinks: ['capture'], lowestLevel: 'debug' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });

  try {
    const address = mirror.address();

    await visit(address);
    await open('/plain');
  } finally {
    if (logging) await configure({ ...logging, reset: true });
  }

  expect(records.map(({ properties }) => properties)).toEqual([
    expect.objectContaining({ id: 'board', method: 'GET', path: '/', status: 303 }),
    expect.objectContaining({ id: 'board', method: 'GET', path: '/plain', status: 200 }),
  ]);

  const logged = JSON.stringify(records.map(({ properties }) => properties));

  expect(logged).not.toContain('visor-site-ticket');
  expect(logged).not.toContain(SESSION.split('=')[1] ?? '');
});

test('over https the session cookie is host-only, secure and kept to these sites', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-mirror-'));

  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      // macOS's LibreSSL writes the curve's parameters out in full, which Bun's BoringSSL can't read.
      '-pkeyopt',
      'ec_param_enc:named_curve',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-keyout',
      join(directory, 'key.pem'),
      '-out',
      join(directory, 'cert.pem'),
    ],
    { stdio: 'ignore' },
  );

  const tls = {
    cert: await readFile(join(directory, 'cert.pem'), 'utf8'),
    key: await readFile(join(directory, 'key.pem'), 'utf8'),
  };

  const secure = openMirror({ ...HERE, tls }, { id: 'board', port: 0, localUrl }, signing);

  try {
    const response = await fetch(secure.address(), {
      redirect: 'manual',
      tls: { rejectUnauthorized: false },
    });

    expect(response.headers.get('location')).toStartWith('https://127.0.0.1:');
    expect(response.headers.get('set-cookie')).toMatch(
      /^__Host-visor\.site=[^;]+; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/,
    );
  } finally {
    await secure.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

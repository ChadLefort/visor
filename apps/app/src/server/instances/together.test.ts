import { afterAll, beforeAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CHAT_PATH,
  LINK_CLAIM_PATH,
  LINK_NOW_PATH,
  LINK_PAIR_PATH,
  LINK_REPORT_PATH,
  LINK_SYNC_PATH,
} from '@visor/shared/link';
import { RequestError } from '@visor/shared/responses';

import { createMemorySecretRows } from '@/server/database/secret-rows';
import { fakeInterval } from '@/server/interval.fixture';
import { createPairing } from '@/server/link/pairing';
import { createLinkService } from '@/server/link/service';
import { createAuthority, issueOwnLeaf } from '@/server/local-backend/sharing/authority';
import type { SharingOptions, SharingStatus } from '@/server/local-backend/sharing/sharing-runtime';
import type { SharingControl } from '@/server/sharing/listener';
import { createSharingService } from '@/server/sharing/service';

import { checkInstances } from './check';

// Three backends in this process, each behind real TLS on a Unix socket of its own, so every call
// between them is checked as on a home network: Cake leads, holds the group's authority and
// serves the owner's own certificate files, reached through a stand-in for its reverse proxy's
// public address; the two Macs share as visor-<name>.local with Visor's own certificates.

type Reply = unknown;

type Route = (headers: Headers, body: unknown) => Promise<Reply> | Reply;

type Node = {
  name: string;
  url: string;
  hostname: string;
  root: string;
  link: ReturnType<typeof fakeInterval<ReturnType<typeof createLinkService>>>;
  sharing: ReturnType<typeof createSharingService>;
  pairing: ReturnType<typeof createPairing>;
  values: Record<string, unknown>;
  heard: { path: string; from?: string; body: unknown }[];
  restarts: number;
  /** What serves each of its host names. */
  servers: Map<string, ReturnType<typeof Bun.serve>>;
};

const world = {
  dir: '',
  /** Where each host name answers: its socket. */
  sockets: new Map<string, string>(),
  /** Stand-ins for the public authorities reverse proxies' certificates are from. */
  publicRoots: [] as string[],
  nodes: new Map<string, Node>(),
};

const openssl = (args: string[]) => execFileSync('openssl', args, { stdio: 'ignore' });

// A self-signed certificate for `host`, as a hand-made or a public one stands in here.
const selfSigned = (folder: string, host: string) => {
  const certificate = join(folder, 'visor.pem');
  const key = join(folder, 'visor-key.pem');

  openssl([
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-days',
    '2',
    '-subj',
    `/CN=${host}`,
    '-addext',
    `subjectAltName=DNS:${host}`,
    '-keyout',
    key,
    '-out',
    certificate,
  ]);

  return { certificate, key };
};

/**
 * Every call goes to the socket for its host, with the TLS the product chose. One that chose none
 * trusts the system's authorities, which the public stand-in is here.
 */
const transport = (async (input: string | URL | Request, init?: BunFetchRequestInit) => {
  const url = new URL(String(input));
  const unix = world.sockets.get(url.hostname);

  if (!unix) throw new TypeError('fetch failed');

  return fetch(url, { ...init, unix, tls: init?.tls ?? { ca: world.publicRoots } });
}) as typeof fetch;

const answer = async (route: Route | undefined, request: Request) => {
  if (!route) return Response.json({ error: 'Endpoint not found.' }, { status: 404 });

  try {
    const reply = await route(request.headers, await request.json().catch(() => ({})));

    return reply === undefined
      ? Response.json({ error: 'Unknown linked instance.' }, { status: 401 })
      : Response.json(reply);
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 500;

    return Response.json({ error: (error as Error).message }, { status });
  }
};

// A chat handed over, or how one went, is heard and answered as the keyed routes would.
const heard =
  (node: Node, path: string): Route =>
  (headers, body) => {
    const from = node.link.caller(headers)?.url;

    if (!from) return undefined;

    node.heard.push({ path, from, body });

    return path === LINK_CHAT_PATH ? { key: `chat-on-${node.name}` } : { ok: true };
  };

const routes = (node: Node): Record<string, Route> => ({
  [LINK_ACCEPT_PATH]: (_headers, body) => node.link.accept(body),
  [LINK_SYNC_PATH]: (headers, body) => node.link.receive(headers, body),
  [LINK_NOW_PATH]: (headers) => node.link.nowFor(headers),
  [LINK_BACKEND_PATH]: (headers, body) => node.link.backendFor(headers, body),
  [LINK_CLAIM_PATH]: (headers) => node.link.claim(headers),
  [LINK_CERTIFICATE_PATH]: (headers, body) => {
    const caller = node.link.caller(headers);

    return caller ? node.sharing.signForMember(caller.url, body) : undefined;
  },
  [LINK_CHAT_PATH]: heard(node, LINK_CHAT_PATH),
  [LINK_REPORT_PATH]: heard(node, LINK_REPORT_PATH),
});

const handle = (node: Node) => async (request: Request) => {
  const path = new URL(request.url).pathname;

  if (path === LINK_PAIR_PATH) {
    const { status, body } = await node.pairing.receive(await request.json());

    return Response.json(body, { status });
  }

  return answer(routes(node)[path], request);
};

// Serves `host` on a socket of its own with this certificate, replacing what served it before.
const serve = async (node: Node, host: string, tls: { cert: string; key: string }) => {
  const unix = join(world.dir, `${host}.sock`);

  await node.servers.get(host)?.stop(true);
  await rm(unix, { force: true });
  node.servers.set(host, Bun.serve({ unix, tls, fetch: handle(node) }));
  world.sockets.set(host, unix);
};

// The backend's LAN listener: it serves the owner's files when sharing names them, else Visor's.
const lanControl = (node: Node): SharingControl => {
  let current: SharingOptions | undefined;

  const status = (): SharingStatus =>
    current ? { state: 'advertising', url: `https://${current.hostname}:3141` } : { state: 'off' };

  return {
    share: async (options) => {
      const hostname = options.hostname ?? node.hostname;

      const tls = options.certificateFile
        ? {
            cert: await Bun.file(options.certificateFile).text(),
            key: await Bun.file(options.privateKeyFile ?? '').text(),
          }
        : await node.sharing.serverCertificate(hostname);

      current = { ...options, hostname };
      await serve(node, hostname, tls);

      return status();
    },
    unshare: async () => {
      current = undefined;

      return status();
    },
    status,
    options: () => current,
  };
};

const linkFor = (node: Node) =>
  fakeInterval(
    createLinkService({
      row: createMemorySecretRows()('link'),
      fields: {
        name: {
          read: async () => node.values.name,
          write: async (value) => {
            node.values.name = value;
          },
        },
      },
      own: async () => ({ name: node.name }),
      authority: () => node.sharing.issuingAuthority(),
      holdAuthority: () => node.sharing.holdAuthority(),
      about: async () => ({ build: '0.1.0 (fixture)', sharing: await node.sharing.describe() }),
      setInstances: async () => undefined,
      issueClaim: () => 'c'.repeat(43),
      nowItems: async () => ({ items: [] }),
      backendRestart: {
        status: () => ({
          bootId: `${node.name}-${node.restarts}`,
          available: true,
          restarting: false,
        }),
        request: () => {
          node.restarts += 1;

          return { bootId: `${node.name}-${node.restarts}`, available: true, restarting: true };
        },
      },
      fetch: transport,
    }),
  );

const sharingFor = (node: Node) =>
  createSharingService({
    row: createMemorySecretRows()('sharing'),
    certificates: createMemorySecretRows()('sharing-tls'),
    control: lanControl(node),
    root: node.root,
    own: async () => ({ name: node.name }),
    linked: () => node.link.view().linked,
    members: () => {
      const view = node.link.view();

      return view.linked ? view.members.map((member) => member.url) : [];
    },
    linkedAddress: () => {
      const view = node.link.view();

      return view.linked ? view.self : undefined;
    },
    groupAuthority: () => node.link.groupAuthority(),
    ask: (holder, body) => node.link.askCertificate(holder, body),
    tools: { platform: 'linux', which: () => undefined, run: async () => '' },
    spawn: () => ({ kill: () => undefined }),
    listenBootstrap: () => ({ stop: () => undefined }),
    discoverAddress: async () => '10.0.1.20',
    watchMs: 3_600_000,
  });

const pairingFor = (node: Node) =>
  createPairing({
    self: async () => {
      const [view, ca] = await Promise.all([node.sharing.view(), node.sharing.issuingAuthority()]);

      return ca && view.certificate === 'visor' ? { url: node.url, ca } : undefined;
    },
    own: async () => ({ name: node.name }),
    holder: async () => node.link.groupAuthority()?.holder,
    // Nearby, as the other Mac advertises itself.
    found: async () => {
      const other = world.nodes.get('Mac Mini');
      const ca = await other?.sharing.issuingAuthority();

      return other && ca
        ? {
            url: other.url,
            ca: new X509Certificate(ca).fingerprint256.replaceAll(':', '').toLowerCase(),
          }
        : undefined;
    },
    link: node.link,
    adoptGroup: node.sharing.adoptGroup,
    notify: () => undefined,
    fetch: transport,
  });

const instance = async (name: string, url: string, hostname: string) => {
  const root = join(world.dir, name.replaceAll(' ', '-').toLowerCase());

  await mkdir(root, { recursive: true });

  const node = {
    name,
    url,
    hostname,
    root,
    values: {},
    heard: [],
    restarts: 0,
    servers: new Map(),
  } as Omit<Node, 'link' | 'sharing' | 'pairing'> as Node;

  node.link = linkFor(node);
  node.sharing = sharingFor(node);
  node.pairing = pairingFor(node);
  await node.link.start();
  world.nodes.set(name, node);

  return node;
};

// A reverse proxy's public address for an instance, with a certificate the system trusts.
const publicAddress = async (node: Node, host: string) => {
  const folder = join(world.dir, host);

  await mkdir(folder, { recursive: true });

  const made = selfSigned(folder, host);
  const cert = await Bun.file(made.certificate).text();

  world.publicRoots.push(cert);
  await serve(node, host, { cert, key: await Bun.file(made.key).text() });
};

// Cake: its own certificate files on the LAN, and its proxy's public address for the group.
const cakeInstance = async () => {
  const cake = await instance('Cake', 'https://cake.example.test', 'visor-cake.local');
  const tls = join(cake.root, 'credentials', 'tls');

  await mkdir(tls, { recursive: true });
  selfSigned(tls, 'visor-cake.local');
  await publicAddress(cake, 'cake.example.test');

  return cake;
};

// Mac M3: linked at its proxy's public address, sharing as visor-m3.local with Visor's certificate.
const m3Instance = async () => {
  const m3 = await instance('Mac M3', 'https://m3.example.test', 'visor-m3.local');

  await publicAddress(m3, 'm3.example.test');

  return m3;
};

const nodes = {
  cake: undefined as unknown as Node,
  m3: undefined as unknown as Node,
  m1: undefined as unknown as Node,
};

beforeAll(async () => {
  world.dir = await mkdtemp(join(tmpdir(), 'visor-together-'));
  nodes.cake = await cakeInstance();
  nodes.m3 = await m3Instance();
  nodes.m1 = await instance('Mac Mini', 'https://visor-mini.local:3141', 'visor-mini.local');

  for (const node of Object.values(nodes)) await node.sharing.setEnabled(true);
});

afterAll(async () => {
  for (const node of world.nodes.values()) {
    node.sharing.close();
    node.link.close();

    for (const server of node.servers.values()) await server.stop(true);
  }

  await rm(world.dir, { recursive: true, force: true });
});

const servedCertificate = async (host: string, ca: string) => {
  const unix = world.sockets.get(host) ?? '';

  return fetch(`https://${host}:3141/`, { unix, tls: { ca: [ca] } }).then(
    () => true,
    () => false,
  );
};

test("Mac M3 joins Cake's group by invite and takes its certificate from Cake's authority", async () => {
  const { cake, m3 } = nodes;
  const { code } = await cake.link.invite({ origin: cake.url });
  const own = (await m3.sharing.issuingAuthority()) ?? '';

  await m3.link.join({ code, origin: m3.url });
  await m3.sharing.resume();

  const group = cake.link.groupAuthority();

  expect(group?.holder).toBe(cake.url);
  expect(m3.link.groupAuthority()).toEqual(group);
  expect(await m3.sharing.issuingAuthority()).toBe(group?.certificate);
  expect(await servedCertificate('visor-m3.local', group?.certificate ?? '')).toBe(true);
  expect(await servedCertificate('visor-m3.local', own)).toBe(false);
  expect((await cake.sharing.view()).certificate).toBe('own');
});

test('Mac Mini links with Mac M3 by a matching code and joins the same authority', async () => {
  const { m3, m1, cake } = nodes;
  const started = await m3.pairing.start('m1');
  const incoming = m1.pairing.view().incoming;

  expect(incoming?.code).toBe(started.outgoing?.code);
  await m1.pairing.confirm(incoming?.id ?? '');
  await m3.pairing.confirm(started.outgoing?.id ?? '');
  // Cake hears of Mac Mini from Mac M3, then signs Mac Mini's certificate on its next look.
  await m3.link.fire();
  await m1.sharing.resume();

  expect(m1.link.view()).toMatchObject({ linked: true, master: cake.url });
  expect(await m1.sharing.issuingAuthority()).toBe(cake.link.groupAuthority()?.certificate);
  expect(
    await servedCertificate('visor-mini.local', cake.link.groupAuthority()?.certificate ?? ''),
  ).toBe(true);
});

test('the group syncs through the leader and each instance answers now, restart and sign-in', async () => {
  const { cake, m3, m1 } = nodes;

  // Mac Mini trades with Cake, the leader, and Cake with both Macs.
  m1.values.name = 'Chad';
  await m1.link.fire();
  await cake.link.fire();
  expect([cake.values.name, m3.values.name]).toEqual(['Chad', 'Chad']);

  const now = await cake.link.linkedNow();

  expect(now.map((entry) => [entry.instance.name, entry.error])).toEqual([
    ['Mac M3', undefined],
    ['Mac Mini', undefined],
  ]);

  const backends = await m1.link.backends();

  expect(backends.map((entry) => entry.backend?.build)).toEqual([
    '0.1.0 (fixture)',
    '0.1.0 (fixture)',
    undefined,
  ]);

  await m1.link.restartBackend({ url: m3.url, bootId: 'Mac M3-0' });
  expect(m3.restarts).toBe(1);

  const signIn = await m3.link.signIn({ url: cake.url, next: '/chat/abc' });

  expect(signIn.url).toStartWith(`${cake.url}/api/auth/linked?claim=`);
});

test('a chat handed to another instance reports back to the one that asked', async () => {
  const { cake, m1 } = nodes;

  expect(await cake.link.ask(m1.url, LINK_CHAT_PATH, { task: 'Look at the build' })).toEqual({
    key: 'chat-on-Mac Mini',
  });
  expect(
    await m1.link.ask(cake.url, LINK_REPORT_PATH, { key: 'chat-on-Mac Mini', done: true }),
  ).toEqual({ ok: true });
  expect(m1.heard).toEqual([
    { path: LINK_CHAT_PATH, from: cake.url, body: { task: 'Look at the build' } },
  ]);
  expect(cake.heard).toEqual([
    { path: LINK_REPORT_PATH, from: m1.url, body: { key: 'chat-on-Mac Mini', done: true } },
  ]);
});

test('the check says how each instance is reached and trusted, and prints no secrets', async () => {
  const { cake } = nodes;

  const report = await checkInstances({
    link: cake.link,
    sharing: cake.sharing,
    build: () => '0.1.0 (fixture)',
    fetch: transport,
  });

  expect(
    report.members.map(({ name, trust, link, reachable }) => [name, reachable, trust, link]),
  ).toEqual([
    ['Cake', true, "the system's certificate authorities", 'accepted'],
    ['Mac M3', true, "the system's certificate authorities", 'accepted'],
    ['Mac Mini', true, "the group's certificate authority", 'accepted'],
  ]);
  expect(report.self.group).toContain('held by this instance');
  expect(JSON.stringify(report)).not.toMatch(/PRIVATE KEY|pil_/);
});

test("a .local server with a certificate from outside the group isn't trusted", async () => {
  const { cake, m1 } = nodes;
  const stranger = createAuthority('Visor on Mallory');
  const leaf = issueOwnLeaf(stranger, { hostname: 'visor-mini.local', now: Date.now() });

  await serve(m1, 'visor-mini.local', { cert: leaf.certificate, key: leaf.privateKey });

  await expect(cake.link.ask(m1.url, LINK_CHAT_PATH, {})).rejects.toThrow(
    "visor-mini.local:3141's certificate isn't one this instance trusts",
  );
});

// The frame checks only who issued the certificate and its signature, since it reaches Visor by address.
const frameAccepts = (certificate: string, authority: string) => {
  const leaf = new X509Certificate(certificate);
  const issuer = new X509Certificate(authority);

  return leaf.checkIssued(issuer) && leaf.verify(issuer.publicKey);
};

test("a frame pinned to the group's authority accepts Cake's certificate once its files move aside", async () => {
  const { cake } = nodes;
  const group = cake.link.groupAuthority()?.certificate ?? '';
  const [handedOut] = await cake.sharing.frameAuthorities();

  // While the owner's files serve, Cake already hands its frame the group's authority.
  expect((await cake.sharing.view()).certificate).toBe('own');
  expect(handedOut).toBe(group);

  const tls = join(cake.root, 'credentials', 'tls');

  await rename(tls, `${tls}-aside`);
  await cake.sharing.setEnabled(true);

  const served = await cake.sharing.serverCertificate('visor-cake.local');

  expect((await cake.sharing.view()).certificate).toBe('visor');
  expect(frameAccepts(served.cert, group)).toBe(true);
  expect(await servedCertificate('visor-cake.local', group)).toBe(true);
});

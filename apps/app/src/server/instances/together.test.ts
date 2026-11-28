import { afterAll, beforeAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LINK_CHAT_PATH, LINK_REPORT_PATH } from '@visor/shared/link';
import type { NeedDismissalInput } from '@visor/shared/needs-you-dismissals';
import { VISOR_SERVICE } from '@visor/shared/network-names';
import { Hono } from 'hono';

import { failure, type PublicEnv } from '~/lib/http/middleware.server';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { fakeInterval } from '~/server/interval.fixture';
import { linkForSharing, pairingSelf } from '~/server/link/application-link';
import type { LinkCaller } from '~/server/link/group-document';
import { createLinkedServerRoutes } from '~/server/link/keyed-route';
import { createPairing } from '~/server/link/pairing';
import { createLinkService } from '~/server/link/service';
import { memoryDismissals } from '~/server/notices/dismissal-store.fixture';
import { createDismissalSync } from '~/server/notices/dismissal-sync';
import { createAuthority, issueOwnLeaf } from '~/server/sharing/authority';
import type { SharingControl } from '~/server/sharing/listener';
import { createSharingService } from '~/server/sharing/service';
import type { SharingOptions, SharingStatus } from '~/server/sharing/sharing-runtime';

import { checkInstances } from './check';

// Five backends in this process, each behind real TLS on a Unix socket of its own, so every call
// between them is checked as on a home network. Studio leads, holds the group's authority and
// serves the owner's own certificate files; Studio, Lab Mac and Den are reached through a stand-in
// for a reverse proxy's public address, set as their own; Mac Mini and Annex go by their
// visor-<name>.local names. All but Studio share with Visor's own certificates and find each
// other by what they advertise.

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
  dismissals: ReturnType<typeof createDismissalSync>;
  /** Dismissal trades its reads of what the others have on now started. */
  trades: Promise<void>[];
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
  /** What each instance advertises as `_visor._tcp` now: its Avahi publisher's arguments. */
  adverts: new Map<string, string[]>(),
};

// What `avahi-browse -rpt` prints for the adverts on the network, one resolved row each.
const browsed = () =>
  [...world.adverts.values()]
    .map(([, , , hostname, name, , port, ...txt]) =>
      [
        '=;eth0;IPv4',
        name,
        VISOR_SERVICE,
        'local',
        hostname,
        '10.0.1.20',
        port,
        txt.map((pair) => `"${pair}"`).join(' '),
      ].join(';'),
    )
    .join('\n');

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
    // macOS's LibreSSL writes the curve's parameters out in full, which Bun's BoringSSL can't read.
    '-pkeyopt',
    'ec_param_enc:named_curve',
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

const heard = (node: Node, path: string) => (caller: LinkCaller, body: unknown) => {
  node.heard.push({ path, from: caller.url, body });

  return path === LINK_CHAT_PATH ? { key: `chat-on-${node.name}` } : { ok: true };
};

const handle = (node: Node) => {
  const app = {
    link: node.link,
    pairing: node.pairing,
    sharing: node.sharing,
    linkedChats: { chatFor: heard(node, LINK_CHAT_PATH), reportFor: heard(node, LINK_REPORT_PATH) },
    notices: { dismissals: node.dismissals },
  } as unknown as Parameters<typeof createLinkedServerRoutes>[0];

  const routes = new Hono<PublicEnv>().onError(failure).route('/', createLinkedServerRoutes(app));

  return (request: Request) => routes.fetch(request, { address: '127.0.0.1' });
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
      host: async () => node.sharing.hostname(),
      about: async () => ({ build: '0.1.0 (fixture)', sharing: await node.sharing.describe() }),
      setInstances: async () => undefined,
      issueClaim: () => 'c'.repeat(43),
      nowItems: async () => ({ items: [], ...(await node.dismissals.nowFields()) }),
      heardNow: (url, answer) => {
        node.trades.push(node.dismissals.heard(url, answer));
      },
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
    ...linkForSharing(node.link),
    tools: {
      platform: 'linux',
      which: (name) => `/usr/bin/${name}`,
      run: async ([tool]) => (tool?.endsWith('avahi-browse') ? browsed() : ''),
      stopMatching: () => {},
    },
    spawn: (command) => {
      if (command.includes(VISOR_SERVICE)) world.adverts.set(node.name, command);

      return {
        kill: () => {
          if (world.adverts.get(node.name) === command) world.adverts.delete(node.name);
        },
      };
    },
    listenBootstrap: () => ({ stop: () => undefined }),
    discoverAddress: async () => '10.0.1.20',
    watchMs: 3_600_000,
  });

const pairingFor = (node: Node) =>
  createPairing({
    self: pairingSelf(node.link, node.sharing),
    own: async () => ({ name: node.name }),
    holder: async () => node.link.groupAuthority()?.holder,
    found: node.sharing.found,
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
    trades: [],
    restarts: 0,
    servers: new Map(),
  } as Omit<Node, 'link' | 'sharing' | 'pairing' | 'dismissals'> as Node;

  node.link = linkFor(node);
  node.sharing = sharingFor(node);
  node.pairing = pairingFor(node);
  node.dismissals = createDismissalSync(memoryDismissals(), {
    self: () => node.url,
    members: () => [],
    send: (to, trade) => node.link.tradeDismissals(to, trade),
  });
  await node.link.start();
  world.nodes.set(name, node);

  return node;
};

// A reverse proxy's public address for an instance, with a certificate the system trusts, which
// its owner set as its own.
const publicAddress = async (node: Node, host: string) => {
  const folder = join(world.dir, host);

  await mkdir(folder, { recursive: true });

  const made = selfSigned(folder, host);
  const cert = await Bun.file(made.certificate).text();

  world.publicRoots.push(cert);
  await serve(node, host, { cert, key: await Bun.file(made.key).text() });
  await node.sharing.setOwnAddress(node.url);
};

const studioInstance = async () => {
  const studio = await instance('Studio', 'https://studio.example.test', 'visor-studio.local');
  const tls = join(studio.root, 'credentials', 'tls');

  await mkdir(tls, { recursive: true });
  selfSigned(tls, 'visor-studio.local');
  await publicAddress(studio, 'studio.example.test');

  return studio;
};

const proxiedInstance = async (name: string, host: string, hostname: string) => {
  const node = await instance(name, `https://${host}`, hostname);

  await publicAddress(node, host);

  return node;
};

const nodes = {
  studio: undefined as unknown as Node,
  lab: undefined as unknown as Node,
  mini: undefined as unknown as Node,
  annex: undefined as unknown as Node,
  den: undefined as unknown as Node,
};

beforeAll(async () => {
  world.dir = await mkdtemp(join(tmpdir(), 'visor-together-'));
  nodes.studio = await studioInstance();
  nodes.lab = await proxiedInstance('Lab Mac', 'lab.example.test', 'visor-lab-mac.local');
  nodes.mini = await instance('Mac Mini', 'https://visor-mini.local:3141', 'visor-mini.local');
  nodes.annex = await instance('Annex', 'https://visor-annex.local:3141', 'visor-annex.local');
  // A proxy's name may hold `.local` without being a network name.
  nodes.den = await proxiedInstance('Den', 'visor-den.local.example.test', 'visor-den.local');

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

const nearby = async (from: Node, name: string) =>
  (await from.sharing.nearby()).find((item) => item.name === name);

// The owner picks `other` from Nearby on `from`, and confirms on both the code they show.
const linkFromNearby = async (from: Node, other: Node) => {
  const row = await nearby(from, other.name);

  if (!row) throw new Error(`${other.name} isn't nearby.`);

  const started = await from.pairing.start(row);
  const id = started.outgoing?.id ?? '';

  expect(other.pairing.view().incoming).toMatchObject([
    { url: from.url, code: started.outgoing?.code, state: 'confirm' },
  ]);
  await other.pairing.approve(id);
  await from.pairing.match(id);

  // `from` answers the note that it was approved at once and finishes linking it after.
  for (let turn = 0; turn < 200 && other.pairing.view().incoming[0]?.state === 'waiting'; turn += 1)
    await Bun.sleep(5);

  expect(other.pairing.view().incoming[0]).toMatchObject({ state: 'linked' });
};

test("Lab Mac joins Studio's group by invite and takes its certificate from Studio's authority", async () => {
  const { studio, lab } = nodes;
  const { code } = await studio.link.invite({ origin: studio.url });
  const own = (await lab.sharing.issuingAuthority()) ?? '';

  await lab.link.join({ code, origin: lab.url });
  await lab.sharing.resume();

  const group = studio.link.groupAuthority();

  expect(group?.holder).toBe(studio.url);
  expect(lab.link.groupAuthority()).toEqual(group);
  expect(await lab.sharing.issuingAuthority()).toBe(group?.certificate);
  expect(await servedCertificate('visor-lab-mac.local', group?.certificate ?? '')).toBe(true);
  expect(await servedCertificate('visor-lab-mac.local', own)).toBe(false);
  expect((await studio.sharing.view()).certificate).toBe('own');
});

test('Mac Mini links with Lab Mac once its owner approves the matching code, and joins the whole group', async () => {
  const { lab, mini, studio } = nodes;

  await linkFromNearby(lab, mini);
  await lab.link.fire();
  await mini.sharing.resume();

  expect(mini.link.view()).toMatchObject({ linked: true, master: studio.url });
  expect(await mini.sharing.issuingAuthority()).toBe(studio.link.groupAuthority()?.certificate);
  expect(
    await servedCertificate('visor-mini.local', studio.link.groupAuthority()?.certificate ?? ''),
  ).toBe(true);
});

test('the group syncs through the leader and each instance answers now, restart and sign-in', async () => {
  const { studio, lab, mini } = nodes;

  mini.values.name = 'Chell';
  await mini.link.fire();
  await studio.link.fire();
  expect([studio.values.name, lab.values.name]).toEqual(['Chell', 'Chell']);

  const now = await studio.link.linkedNow();

  expect(now.map((entry) => [entry.instance.name, entry.error])).toEqual([
    ['Lab Mac', undefined],
    ['Mac Mini', undefined],
  ]);

  const backends = await mini.link.backends();

  expect(backends.map((entry) => entry.backend?.build)).toEqual([
    '0.1.0 (fixture)',
    '0.1.0 (fixture)',
    undefined,
  ]);

  await mini.link.restartBackend({ url: lab.url, bootId: 'Lab Mac-0' });
  expect(lab.restarts).toBe(1);

  const signIn = await lab.link.signIn({ url: studio.url, next: '/chat/abc' });

  expect(signIn.url).toStartWith(`${studio.url}/api/auth/linked?claim=`);
});

test('a chat handed to another instance reports back to the one that asked', async () => {
  const { studio, mini } = nodes;

  expect(await studio.link.ask(mini.url, LINK_CHAT_PATH, { task: 'Look at the build' })).toEqual({
    key: 'chat-on-Mac Mini',
  });
  expect(
    await mini.link.ask(studio.url, LINK_REPORT_PATH, { key: 'chat-on-Mac Mini', done: true }),
  ).toEqual({ ok: true });
  expect(mini.heard).toEqual([
    { path: LINK_CHAT_PATH, from: studio.url, body: { task: 'Look at the build' } },
  ]);
  expect(studio.heard).toEqual([
    { path: LINK_REPORT_PATH, from: mini.url, body: { key: 'chat-on-Mac Mini', done: true } },
  ]);
});

test('reading what another instance has on now trades Needs you dismissals with it', async () => {
  const { studio, mini } = nodes;
  const held = async () => (await mini.dismissals.read()).map(({ key }) => key);

  const mute: NeedDismissalInput = {
    key: 'mute:jira:PROJ-5334:Move to Testing',
    mode: 'mute',
    subject: 'jira:PROJ-5334',
    kind: 'jira',
    label: 'PROJ-5334',
    title: 'A fix',
    action: 'Move to Testing',
  };

  await studio.dismissals.change({ add: [mute] });
  await mini.link.linkedNow();
  await Promise.all(mini.trades.splice(0));

  expect(await held()).toEqual([mute.key]);

  // The link keeps what the others have on now for a few seconds, so this asks straight away.
  await studio.dismissals.change({ remove: [mute.key] });
  await mini.dismissals.heard(studio.url, await studio.dismissals.nowFields());

  expect(await held()).toEqual([]);
});

test('Mac Mini links a .local Visor and one behind its own address from Nearby, and every instance signs the owner in on every other', async () => {
  const { studio, lab, mini, annex, den } = nodes;

  // Den is listed by its own address, with the network name linking pins its authority at.
  expect(await nearby(mini, 'Den')).toMatchObject({
    url: den.url,
    local: 'https://visor-den.local:3141',
    linked: false,
  });
  // Studio's own certificate is from no authority linking with a code could pin.
  expect(await nearby(mini, 'Studio')).toBeUndefined();

  await linkFromNearby(mini, annex);
  await linkFromNearby(mini, den);
  await studio.link.fire();
  await annex.sharing.resume();
  await den.sharing.resume();

  const all = [studio, lab, mini, annex, den];
  const group = studio.link.groupAuthority()?.certificate ?? '';
  const view = den.link.view();

  // The group knows each by the address it goes by, a proxy's or its network name.
  expect(view.linked && view.members.map((member) => member.url)).toEqual(
    all.map((node) => node.url),
  );
  expect(view).toMatchObject({ self: den.url, master: studio.url });
  // Den's network name still gets the group's certificate, for phones and the next one linking it.
  expect(await servedCertificate('visor-den.local', group)).toBe(true);
  expect(await servedCertificate('visor-annex.local', group)).toBe(true);

  // Each signed call goes to the address the group has, trusted as that address is: a network
  // name by the group's authority, a proxy's by the system's.
  for (const from of all)
    for (const to of all.filter((node) => node !== from))
      expect(await from.link.signIn({ url: to.url })).toMatchObject({
        url: expect.stringContaining(`${to.url}/api/auth/linked?claim=`),
        from: from.url,
      });

  expect(await nearby(mini, 'Den')).toMatchObject({ linked: true });
  expect(await nearby(den, 'Lab Mac')).toMatchObject({ url: lab.url, linked: true });
  expect(await nearby(den, 'Mac Mini')).toMatchObject({ url: mini.url, linked: true });

  // Its own address set once linked, Mac Mini is still the member its network name says it is.
  await mini.sharing.setOwnAddress('https://visor-mini.local.example.test');
  expect(await nearby(annex, 'Mac Mini')).toMatchObject({
    url: 'https://visor-mini.local.example.test',
    local: mini.url,
    linked: true,
  });
  await mini.sharing.setOwnAddress(null);
});

test('the check says how each instance is reached and trusted, and prints no secrets', async () => {
  const { studio } = nodes;

  const report = await checkInstances({
    link: studio.link,
    sharing: studio.sharing,
    build: () => '0.1.0 (fixture)',
    fetch: transport,
  });

  expect(
    report.members.map(({ name, trust, link, reachable }) => [name, reachable, trust, link]),
  ).toEqual([
    ['Studio', true, "the system's certificate authorities", 'accepted'],
    ['Lab Mac', true, "the system's certificate authorities", 'accepted'],
    ['Mac Mini', true, "the group's certificate authority", 'accepted'],
    ['Annex', true, "the group's certificate authority", 'accepted'],
    ['Den', true, "the system's certificate authorities", 'accepted'],
  ]);
  expect(report.self.group).toContain('held by this instance');
  expect(JSON.stringify(report)).not.toMatch(/PRIVATE KEY|pil_/);
});

test("a .local server with a certificate from outside the group isn't trusted", async () => {
  const { studio, mini } = nodes;
  const stranger = createAuthority('Visor on Mallory');
  const leaf = issueOwnLeaf(stranger, { hostname: 'visor-mini.local', now: Date.now() });

  await serve(mini, 'visor-mini.local', { cert: leaf.certificate, key: leaf.privateKey });

  await expect(studio.link.ask(mini.url, LINK_CHAT_PATH, {})).rejects.toThrow(
    "visor-mini.local:3141's certificate isn't one this instance trusts",
  );
});

// The frame checks who issued the certificate, its signature and its key, never its name, since it
// reaches Visor by address.
const frameAccepts = (certificate: string, authority: string, keys: readonly string[]) => {
  const leaf = new X509Certificate(certificate);
  const issuer = new X509Certificate(authority);
  const spki = leaf.publicKey.export({ type: 'spki', format: 'der' });

  return (
    leaf.checkIssued(issuer) &&
    leaf.verify(issuer.publicKey) &&
    keys.includes(createHash('sha256').update(spki).digest('hex'))
  );
};

test("a frame pinned to the group's authority accepts Studio's certificate once its files move aside", async () => {
  const { studio } = nodes;
  const group = studio.link.groupAuthority()?.certificate ?? '';

  const {
    authorities: [handedOut],
    keys,
  } = await studio.sharing.frameAuthorities();

  expect((await studio.sharing.view()).certificate).toBe('own');
  expect(handedOut).toBe(group);

  const tls = join(studio.root, 'credentials', 'tls');

  await rename(tls, `${tls}-aside`);
  await studio.sharing.setEnabled(true);

  const served = await studio.sharing.serverCertificate('visor-studio.local');

  expect((await studio.sharing.view()).certificate).toBe('visor');
  // Listed while the owner's files still served, before Visor issued it.
  expect(frameAccepts(served.cert, group, keys)).toBe(true);
  expect(await servedCertificate('visor-studio.local', group)).toBe(true);

  // A member's, from the same authority, never passes for Studio, as a removed member's wouldn't.
  const member = await nodes.mini.sharing.serverCertificate('visor-mini.local');

  expect(new X509Certificate(member.cert).checkIssued(new X509Certificate(group))).toBe(true);
  expect(frameAccepts(member.cert, group, keys)).toBe(false);
});

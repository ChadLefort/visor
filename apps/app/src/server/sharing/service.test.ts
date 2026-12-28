import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { fakeInterval } from '~/server/interval.fixture';

import { createAuthority, issueOwnLeaf, keyFingerprint } from './authority';
import { createCertificates } from './certificates';
import type { GroupAuthority } from './group';
import type { SharingControl } from './listener';
import type { MdnsTools } from './mdns';
import { createSharingService } from './service';
import type { SharingOptions, SharingStatus } from './sharing-schemas';

afterEach(() => {
  setSystemTime();
});

const fakeControl = () => {
  let current: SharingOptions | undefined;
  let failed = false;
  let refusal: string | undefined;
  let stuck: string | undefined;
  const shared: SharingOptions[] = [];

  const status = (): SharingStatus =>
    current
      ? {
          state: failed ? 'failed' : 'advertising',
          url: `https://${current.hostname ?? 'visor.local'}:3141`,
        }
      : { state: 'off' };

  const control: SharingControl = {
    share: async (options) => {
      if (refusal) {
        const reason = refusal;

        refusal = undefined;
        current = undefined;

        throw new Error(reason);
      }

      current = options;
      failed = false;
      shared.push(options);

      return status();
    },
    unshare: async () => {
      if (stuck) throw new Error(stuck);

      current = undefined;

      return status();
    },
    status,
    options: () => current,
  };

  return {
    control,
    shared,
    fail: () => {
      failed = true;
    },
    refuseOnce: (reason: string) => {
      refusal = reason;
    },
    stick: (reason?: string) => {
      stuck = reason;
    },
  };
};

const fixture = ({
  answers = new Map<string, string[]>(),
  ownFiles = false,
  linked = false,
  linkedAddress = undefined as string | undefined,
  members = ['https://visor-den.local:3141'],
  groupAuthority = undefined as GroupAuthority | undefined,
  control = fakeControl(),
  rows = createMemorySecretRows(),
  ask = async (_holder: string, _body: unknown): Promise<unknown> => {
    throw new Error('Nothing here asks the group.');
  },
  tellGroup = async (): Promise<unknown> => undefined,
  discoverAddress = async () => '10.0.1.20',
} = {}) => {
  const asked: string[][] = [];
  const spawned: string[][] = [];
  const killed: string[][] = [];
  const security: string[][] = [];

  const tools: MdnsTools = {
    platform: 'darwin',
    which: () => undefined,
    stopMatching: () => {},
    run: async (command) => {
      asked.push(command);

      const host = command.at(-1) ?? '';

      return (answers.get(host) ?? [])
        .map((address) => `12:00:00.000  Add  40000002  6  ${host}.  ${address}  120`)
        .join('\n');
    },
  };

  const service = createSharingService({
    row: rows('sharing'),
    certificates: rows('sharing-tls'),
    control: control.control,
    root: '/fixture/profile',
    own: async () => ({ name: 'Lab Mac', icon: 'laptop' }),
    spawn: (command) => {
      spawned.push(command);

      return { kill: () => killed.push(command), exitCode: null, signalCode: null };
    },
    security: async (args) => {
      security.push(args);

      return true;
    },
    linked: () => linked,
    members: () => members,
    linkedAddress: () => linkedAddress,
    groupAuthority: () => groupAuthority,
    memberHost: () => undefined,
    ask,
    tellGroup,
    tools,
    discoverAddress,
    exists: async () => ownFiles,
    listenBootstrap: () => ({ stop: () => undefined }),
  });

  return { service, rows, asked, spawned, killed, security, shared: control.shared };
};

test('sharing starts off, named for the instance, and turns on under visor-<name>.local', async () => {
  const { service, shared } = fixture();

  expect(await service.view()).toMatchObject({
    available: true,
    enabled: false,
    state: 'off',
    name: 'lab-mac',
    hostname: 'visor-lab-mac.local',
    certificate: 'visor',
    publishing: 'bonjour',
  });

  const view = await service.setEnabled(true);

  expect(view).toMatchObject({
    enabled: true,
    state: 'advertising',
    url: 'https://visor-lab-mac.local:3141',
  });
  expect(shared).toEqual([{ address: '10.0.1.20', hostname: 'visor-lab-mac.local' }]);
  expect((await service.setEnabled(false)).enabled).toBe(false);
});

test("Visor's own authority issues the certificate, keeping it until the name changes", async () => {
  const { service, rows } = fixture();
  const first = await service.serverCertificate('visor-lab-mac.local');
  const again = await service.serverCertificate('visor-lab-mac.local');
  const renamed = await service.serverCertificate('visor-tower.local');
  const stored = (await rows('sharing-tls').read()) as { authority: { certificate: string } };
  const authority = new X509Certificate(stored.authority.certificate);

  expect(again).toEqual(first);
  expect(renamed.cert).not.toBe(first.cert);
  expect(authority.subject).toContain('CN=Visor on Lab Mac');
  expect(new X509Certificate(renamed.cert).checkIssued(authority)).toBe(true);
  expect(new X509Certificate(renamed.cert).subjectAltName).toBe('DNS:visor-tower.local');
});

test('the phone is handed the authority behind the LAN certificate, with its hash, once there is one', async () => {
  const { service } = fixture();

  expect(await service.authority()).toEqual({ authority: null });

  const leaf = await service.serverCertificate('visor-lab-mac.local');
  const { authority } = await service.authority();
  const der = Buffer.from(authority?.der ?? '', 'base64');

  expect(new X509Certificate(leaf.cert).checkIssued(new X509Certificate(der))).toBe(true);
  expect(authority?.sha256).toBe(new Bun.CryptoHasher('sha256').update(der).digest('hex'));
});

test("the owner's own certificate files win", async () => {
  const { service, shared } = fixture({ ownFiles: true });

  await service.setEnabled(true);

  expect(shared[0]).toMatchObject({
    address: '10.0.1.20',
    certificateFile: '/fixture/profile/credentials/tls/visor.pem',
    privateKeyFile: '/fixture/profile/credentials/tls/visor-key.pem',
  });
  expect((await service.view()).certificate).toBe('own');
});

test("a frame trusts Visor's own authority even while the owner's own files serve, and a group's too", async () => {
  const { service, rows } = fixture({ ownFiles: true });

  await service.setEnabled(true);

  const {
    authorities: [own, ...rest],
    keys,
  } = await service.frameAuthorities();

  const stored = (await rows('sharing-tls').read()) as {
    authority: { certificate: string };
    key: string;
  };

  expect(rest).toEqual([]);
  expect(own).toBe(stored.authority.certificate);
  expect(new X509Certificate(own ?? '').ca).toBe(true);
  expect(keys).toEqual([keyFingerprint(stored.key)]);
  expect(await service.frameAuthorities()).toEqual({ authorities: [own ?? ''], keys });

  const group = createAuthority('Visor on Den');

  const leaf = {
    ...issueOwnLeaf(group, { hostname: 'visor-lab-mac.local' }),
    hostname: 'visor-lab-mac.local',
  };

  await createCertificates(rows('sharing-tls'), { restart: async () => {}, now: Date.now }).adopt({
    authority: group.certificate,
    holder: 'https://visor-den.local:3141',
    leaf,
  });
  expect(await service.frameAuthorities()).toEqual({
    authorities: [group.certificate, own ?? ''],
    keys,
  });
});

test('a name another device answers for is taken, and the next free one is offered', async () => {
  const { service } = fixture({
    answers: new Map([
      ['visor-lab.local', ['10.0.1.30']],
      ['visor-lab-2.local', ['10.0.1.31']],
    ]),
  });

  expect(await service.checkName('lab')).toEqual({ available: false, suggestion: 'lab-3' });
  expect(await service.checkName('tower')).toEqual({ available: true });
  await expect(service.setName('lab')).rejects.toThrow('taken');
  await expect(service.checkName('Not Valid')).rejects.toThrow('lower case');
});

test("this machine's own answer doesn't make its name taken", async () => {
  const { service } = fixture({ answers: new Map([['visor-lab.local', ['10.0.1.20']]]) });

  await service.setEnabled(true);

  expect(await service.checkName('lab')).toEqual({ available: true });
});

test('renaming shares again under the new name, and a linked instance keeps its name but may take its own address', async () => {
  const { service, shared } = fixture();

  await service.setEnabled(true);

  expect((await service.setName('tower')).hostname).toBe('visor-tower.local');
  expect(shared.at(-1)).toEqual({ address: '10.0.1.20', hostname: 'visor-tower.local' });

  const named = fixture({ linked: true, linkedAddress: 'https://visor-lab-mac.local:3141' });

  await expect(named.service.setName('tower')).rejects.toThrow('knows this instance as');
  expect((await named.service.view()).nameLocked).toContain('visor-lab-mac.local');
  expect((await named.service.setOwnAddress('https://lab.home.example')).url).toBe(
    'https://lab.home.example',
  );
  expect((await named.service.setOwnAddress(null)).url).toBe('https://visor-lab-mac.local:3141');
});

test('the proxy address a group knew this instance by stays its own once the group is gone', async () => {
  const rows = createMemorySecretRows();
  const linked = fixture({ rows, linked: true, linkedAddress: 'https://lab.home.example' });

  await linked.service.setEnabled(true);
  expect(await linked.service.view()).toMatchObject({
    url: 'https://lab.home.example',
    ownAddress: 'https://lab.home.example',
    addressFromGroup: true,
  });
  await expect(linked.service.setOwnAddress(null)).rejects.toThrow("stays while it's linked");
  linked.service.close();

  const again = fixture({ rows, linked: true, linkedAddress: 'https://visor-lab-mac.local:3141' });
  const view = await again.service.setEnabled(true);

  expect(view).toMatchObject({
    url: 'https://lab.home.example',
    ownAddress: 'https://lab.home.example',
  });
  expect((await again.service.setOwnAddress(null)).url).toBe('https://visor-lab-mac.local:3141');
  await again.service.setOwnAddress('https://lab.home.example');
  expect(await again.service.trustedOrigins()).toEqual([
    'https://lab.home.example',
    'https://visor-lab-mac.local:3141',
  ]);
  again.service.close();

  const named = fixture({ linked: true, linkedAddress: 'https://visor-lab-mac.local:3141' });

  expect((await named.service.setEnabled(true)).ownAddress).toBeUndefined();
  named.service.close();
});

test("a linked rename the group's holder won't sign is refused, and sharing stays under the old name", async () => {
  const told: (string | undefined)[] = [];
  const asked: (string | undefined)[] = [];

  const linked = fixture({
    linked: true,
    linkedAddress: 'https://lab.home.example',
    groupAuthority: {
      holder: 'https://visor-den.local:3141',
      certificate: createAuthority('Visor on Den').certificate,
    },
    ask: async () => {
      asked.push(linked.service.hostname());

      throw new Error('Ask for your own network name.');
    },
    tellGroup: async () => {
      told.push(linked.service.hostname());
    },
  });

  await linked.service.serverCertificate('visor-lab-mac.local');
  await linked.service.setEnabled(true);
  expect(told).toEqual(['visor-lab-mac.local']);

  await expect(linked.service.setName('tower')).rejects.toThrow('keeps its current name');
  expect(asked.at(-1)).toBe('visor-tower.local');
  expect(told).toEqual(['visor-lab-mac.local', 'visor-tower.local', 'visor-lab-mac.local']);
  expect((await linked.service.view()).name).toBe('lab-mac');
  expect(linked.shared.at(-1)).toEqual({ address: '10.0.1.20', hostname: 'visor-lab-mac.local' });
  linked.service.close();
});

test('an instance left alone in its group can rename, with no others to lose it', async () => {
  const self = 'https://visor-lab-mac.local:3141';
  const { service } = fixture({ linked: true, linkedAddress: self, members: [self] });

  await service.setEnabled(true);

  expect((await service.setName('tower')).hostname).toBe('visor-tower.local');
});

test('a linked instance the group knows by its proxy address can rename, and its advert follows', async () => {
  const { service, shared, spawned } = fixture({
    linked: true,
    linkedAddress: 'https://lab.home.example',
  });

  const advertised = () =>
    spawned
      .at(-1)
      ?.find((arg) => arg.startsWith('url='))
      ?.slice(4);

  expect((await service.setEnabled(true)).url).toBe('https://lab.home.example');
  expect(advertised()).toBe('https://lab.home.example');
  expect((await service.setName('tower')).hostname).toBe('visor-tower.local');
  expect(shared.at(-1)).toEqual({ address: '10.0.1.20', hostname: 'visor-tower.local' });

  const own = await service.setOwnAddress('https://tower.home.example');

  expect(own.url).toBe('https://tower.home.example');
  expect(advertised()).toBe(own.url);
  expect(spawned.at(-1)).toContain('local=https://visor-tower.local:3141');
  service.close();
});

test('sharing started at launch with the owner’s files stays on once the files are moved away', async () => {
  const withFiles = fixture({ ownFiles: true });
  const files = { address: '10.0.1.20', certificateFile: '/a.pem', privateKeyFile: '/a-key.pem' };

  expect((await withFiles.service.fromControl(files, true)).state).toBe('advertising');

  const moved = fixture({ rows: withFiles.rows });

  expect((await moved.service.fromControl({ address: '10.0.1.20' }, true)).state).toBe(
    'advertising',
  );
  expect((await moved.service.view()).certificate).toBe('visor');
});

test('a launch shares only what the owner left on; a share command turns it on', async () => {
  const files = { address: '10.0.1.20', certificateFile: '/a.pem', privateKeyFile: '/a-key.pem' };
  const launched = fixture();

  expect((await launched.service.fromControl(files, true)).state).toBe('advertising');
  await launched.service.setEnabled(false);
  expect((await launched.service.fromControl(files, true)).state).toBe('off');

  const fresh = fixture();

  expect((await fresh.service.fromControl({ address: '10.0.1.20' }, true)).state).toBe('off');
  expect(
    (
      await fresh.service.fromControl(
        { address: '10.0.1.20', hostname: 'visor-studio.local' },
        false,
      )
    ).url,
  ).toBe('https://visor-studio.local:3141');
  expect((await fresh.service.view()).name).toBe('studio');
});

test('resume shares again only when the owner left sharing on', async () => {
  const off = fixture();

  await off.service.resume();
  expect(off.shared).toHaveLength(0);

  const on = fixture();

  await on.service.setEnabled(true);

  const restarted = fixture({ rows: on.rows });

  await restarted.service.resume();
  expect(restarted.shared).toEqual([{ address: '10.0.1.20', hostname: 'visor-lab-mac.local' }]);
});

test('without a backend, sharing is unavailable', async () => {
  const rows = createMemorySecretRows();

  const service = createSharingService({
    row: rows('sharing'),
    certificates: rows('sharing-tls'),
    root: '/fixture/profile',
    own: async () => ({}),
    linked: () => false,
    members: () => [],
    linkedAddress: () => undefined,
    groupAuthority: () => undefined,
    memberHost: () => undefined,
    ask: async () => undefined,
    tellGroup: async () => undefined,
    discoverAddress: async () => '10.0.1.20',
    exists: async () => false,
  });

  expect((await service.view()).available).toBe(false);
  await expect(service.setEnabled(true)).rejects.toThrow("can't share");
});

test('a linked instance advertises the address its group knows it by, so Nearby marks it linked', async () => {
  const { service, spawned } = fixture({ linked: true, linkedAddress: 'https://lab.home.example' });

  await service.setEnabled(true);
  await service.serverCertificate('visor-lab-mac.local');
  await service.resume();

  expect(spawned.at(-1)).toContain('url=https://lab.home.example');
});

test('while sharing, the instance advertises itself as _visor._tcp with its badge and authority', async () => {
  const { service, spawned, killed } = fixture();

  await service.setEnabled(true);
  await service.serverCertificate('visor-lab-mac.local');
  await service.resume();

  const command = spawned.at(-1) ?? [];

  expect(command.slice(0, 6)).toEqual([
    '/usr/bin/dns-sd',
    '-R',
    'Lab Mac',
    '_visor._tcp',
    'local.',
    '3141',
  ]);
  expect(command).toContain('v=1');
  expect(command).toContain('url=https://visor-lab-mac.local:3141');
  expect(command).toContain('icon=laptop');
  expect(command.some((pair) => /^ca=[0-9a-f]{64}$/.test(pair))).toBe(true);
  expect(command.some((pair) => /^id=[0-9a-f]{16}$/.test(pair))).toBe(true);

  await service.setEnabled(false);
  expect(killed.at(-1)).toEqual(command);
  service.close();
});

test('a new LAN address shares again there', async () => {
  let address = '10.0.1.20';
  const rows = createMemorySecretRows();
  const control = fakeControl();

  const service = createSharingService({
    row: rows('sharing'),
    certificates: rows('sharing-tls'),
    control: control.control,
    root: '/fixture/profile',
    own: async () => ({ name: 'Lab Mac' }),
    linked: () => false,
    members: () => [],
    linkedAddress: () => undefined,
    groupAuthority: () => undefined,
    memberHost: () => undefined,
    ask: async () => undefined,
    tellGroup: async () => undefined,
    tools: {
      platform: 'linux',
      which: () => undefined,
      run: async () => '',
      stopMatching: () => {},
    },
    discoverAddress: async () => address,
    exists: async () => false,
    listenBootstrap: () => ({ stop: () => undefined }),
  });

  await service.setEnabled(true);
  address = '192.168.4.7';
  await service.resume();

  expect(control.shared.at(-1)).toEqual({
    address: '192.168.4.7',
    hostname: 'visor-lab-mac.local',
  });
  service.close();
});

test('sharing that stopped on its own shares again', async () => {
  const control = fakeControl();
  const { service } = fixture({ control });

  await service.setEnabled(true);
  control.fail();
  await service.resume();

  expect(control.shared).toHaveLength(2);
  expect((await service.view()).state).toBe('advertising');
  service.close();
});

const watched = (options: Parameters<typeof fixture>[0]) => {
  const { service, shared } = fixture(options);
  const { start, fire, close } = fakeInterval({ ...service, start: service.resume });

  return { service, shared, start, close, check: fire };
};

test('sharing left on starts once the network is back, and says why it was off until then', async () => {
  const on = fixture();

  await on.service.setEnabled(true);
  on.service.close();

  let network = false;

  const { service, shared, start, check, close } = watched({
    rows: on.rows,
    discoverAddress: async () => {
      if (!network) throw new Error('No LAN address was found.');

      return '10.0.1.20';
    },
  });

  await start();
  await check();
  expect(shared).toEqual([]);
  expect((await service.view()).problem).toBe('No LAN address was found.');

  network = true;
  await check();
  await check();
  expect(shared).toEqual([{ address: '10.0.1.20', hostname: 'visor-lab-mac.local' }]);
  expect((await service.view()).problem).toBeUndefined();
  close();
});

test('a switch-on that failed stays on in Settings with its reason, until it is turned off', async () => {
  let network = false;

  const { service, shared, start, check, close } = watched({
    discoverAddress: async () => {
      if (!network) throw new Error('No LAN address was found.');

      return '10.0.1.20';
    },
  });

  await start();
  await expect(service.setEnabled(true)).rejects.toThrow('No LAN address was found.');
  expect(await service.view()).toMatchObject({
    enabled: true,
    state: 'off',
    problem: 'No LAN address was found.',
  });

  expect(await service.setEnabled(false)).toMatchObject({ enabled: false });
  network = true;
  await check();
  expect(shared).toEqual([]);
  expect((await service.view()).problem).toBeUndefined();
  close();
});

test('sharing that could not start again after it stopped is tried at the next check', async () => {
  const control = fakeControl();
  const { service, shared, start, check, close } = watched({ control });

  await service.setEnabled(true);
  await start();
  control.fail();
  control.refuseOnce('The mDNS publisher did not register.');
  await check();
  expect((await service.view()).state).toBe('off');

  await check();
  expect(shared).toHaveLength(2);
  expect((await service.view()).state).toBe('advertising');
  close();
});

test('sharing stopped by the unshare command stays off, even while a failed start was being retried', async () => {
  const control = fakeControl();
  const { service, shared, start, check, close } = watched({ control });

  await service.setEnabled(true);
  await start();
  await service.unshare();
  await check();
  expect(shared).toHaveLength(1);

  control.refuseOnce('The mDNS publisher did not register.');
  await expect(service.setEnabled(true)).rejects.toThrow('did not register');
  await service.unshare();
  await check();
  expect(shared).toHaveLength(1);
  close();
});

test('the unshare command stops advertising at once, and keeps the reason sharing failed until it stops', async () => {
  const control = fakeControl();
  const { service, spawned, killed } = fixture({ control });

  await service.setEnabled(true);
  expect(killed).toEqual([]);
  expect(await service.unshare()).toEqual({ state: 'off' });
  expect(killed).toEqual(spawned);

  control.refuseOnce('The mDNS publisher did not register.');
  await expect(service.setEnabled(true)).rejects.toThrow('did not register');
  control.stick('cleanup failed');
  await expect(service.unshare()).rejects.toThrow('cleanup failed');
  expect((await service.view()).problem).toBe('The mDNS publisher did not register.');

  control.stick();
  await service.unshare();
  expect((await service.view()).problem).toBeUndefined();
  service.close();
});

test("a certificate that can't be read is replaced", async () => {
  const { service, rows, shared } = fixture();
  const row = rows('sharing-tls');

  await service.setEnabled(true);
  await service.serverCertificate('visor-lab-mac.local');

  const stored = (await row.read()) as { leaf: object };

  await row.write({ ...stored, leaf: { ...stored.leaf, certificate: 'cut off' } });
  await service.resume();
  expect(shared).toHaveLength(2);
  service.close();
});

test("sharing starts again with a new certificate within a month of the old one's expiry", async () => {
  const { service, shared } = fixture();
  const day = 24 * 60 * 60_000;
  const issued = Date.now();

  await service.setEnabled(true);
  await service.serverCertificate('visor-lab-mac.local');

  setSystemTime(issued + 300 * day);
  await service.resume();
  expect(shared).toHaveLength(1);

  setSystemTime(issued + 380 * day);
  await service.resume();
  expect(shared).toHaveLength(2);
  service.close();
});

test("sharing isn't started again for a certificate that ends with its authority", async () => {
  const { service, shared } = fixture();
  const issued = Date.now();

  await service.serverCertificate('visor-lab-mac.local');
  setSystemTime(issued + 3625 * 24 * 60 * 60_000);
  await service.serverCertificate('visor-lab-mac.local');
  await service.setEnabled(true);
  await service.resume();
  expect(shared).toHaveLength(1);
  service.close();
});

test("the owner's own files are never restarted for a Visor certificate that runs out", async () => {
  const files = { address: '10.0.1.20', certificateFile: '/a.pem', privateKeyFile: '/a-key.pem' };
  const { service, shared } = fixture();

  await service.serverCertificate('visor-lab-mac.local');
  await service.fromControl(files, false);
  setSystemTime(Date.now() + 380 * 24 * 60 * 60_000);
  await service.resume();
  expect(shared).toEqual([files]);
  service.close();
});

test("this Mac trusts Visor's authority when asked, until sharing is turned off", async () => {
  const { service, security } = fixture();

  expect((await service.setEnabled(true)).macTrust).toBe('untrusted');
  expect((await service.trustOnThisMac()).macTrust).toBe('trusted');
  expect(security[0]?.slice(0, 4)).toEqual(['add-trusted-cert', '-r', 'trustRoot', '-k']);
  expect(security[0]?.[4]).toEndWith('/Library/Keychains/login.keychain-db');

  await service.setEnabled(false);

  expect(security.map((args) => args[0])).toEqual([
    'add-trusted-cert',
    'remove-trusted-cert',
    'delete-certificate',
  ]);
  expect((await service.view()).macTrust).toBe('untrusted');
});

test('an authority this Mac trusted before comes out of the keychain when another goes in', async () => {
  const rows = createMemorySecretRows();
  const stale = createAuthority('Visor on Tower').certificate;

  await rows('sharing').write({ id: 'a'.repeat(16), phones: 0, macAuthorities: [stale] });

  const { service, security } = fixture({ rows });

  await service.setEnabled(true);
  await service.trustOnThisMac();
  expect(security.map((args) => args[0])).toEqual([
    'add-trusted-cert',
    'remove-trusted-cert',
    'delete-certificate',
  ]);

  await service.setEnabled(false);
  expect(security.map((args) => args[0]).slice(3)).toEqual([
    'remove-trusted-cert',
    'delete-certificate',
  ]);
});

test('Add a phone makes a QR code for a one-time setup address once sharing is on', async () => {
  const { service } = fixture();

  await expect(service.addPhone()).rejects.toThrow('Turn on');
  await service.setEnabled(true);
  await service.serverCertificate('visor-lab-mac.local');
  await service.resume();

  const phone = await service.addPhone();

  const { authority } = await service.authority();

  expect(phone.url).toMatch(/^http:\/\/10\.0\.1\.20:3140\/phone\?code=[\w-]+&ca=[0-9a-f]{64}$/);
  expect(new URL(phone.url).searchParams.get('ca')).toBe(authority?.sha256 ?? '');
  expect(phone.fingerprint).toBe(authority?.sha256 ?? '');
  expect(phone.svg).toStartWith('<svg');
  service.close();
});

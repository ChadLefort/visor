import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createAuthority, issueOwnLeaf, keyFingerprint } from './authority';
import { createCertificates } from './certificates';
import type { GroupAuthority } from './group';
import type { SharingControl } from './listener';
import type { MdnsTools } from './mdns';
import { createSharingService } from './service';
import type { SharingOptions, SharingStatus } from './sharing-runtime';

const fakeControl = () => {
  let current: SharingOptions | undefined;
  const shared: SharingOptions[] = [];

  const status = (): SharingStatus =>
    current
      ? { state: 'advertising', url: `https://${current.hostname ?? 'visor.local'}:3141` }
      : { state: 'off' };

  const control: SharingControl = {
    share: async (options) => {
      current = options;
      shared.push(options);

      return status();
    },
    unshare: async () => {
      current = undefined;

      return status();
    },
    status,
    options: () => current,
  };

  return { control, shared };
};

const fixture = ({
  answers = {} as Record<string, string[]>,
  ownFiles = false,
  linked = false,
  linkedAddress = undefined as string | undefined,
  members = ['https://visor-den.local:3141'],
  groupAuthority = undefined as GroupAuthority | undefined,
  control = fakeControl(),
  rows = createMemorySecretRows(),
  ask = undefined as ((holder: string, body: unknown) => Promise<unknown>) | undefined,
  tellGroup = undefined as (() => Promise<unknown>) | undefined,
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

      return (answers[host] ?? [])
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

      return { kill: () => killed.push(command) };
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
    discoverAddress: async () => '10.0.1.20',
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
  // The key Visor's own certificate will be for, made before it serves one.
  expect(keys).toEqual([keyFingerprint(stored.key)]);
  expect(await service.frameAuthorities()).toEqual({ authorities: [own ?? ''], keys });

  // A certificate from the group's authority puts that one first; this one's own stays trusted.
  const group = createAuthority('Visor on Den');

  const leaf = {
    ...issueOwnLeaf(group, { hostname: 'visor-lab-mac.local' }),
    hostname: 'visor-lab-mac.local',
  };

  await createCertificates(rows('sharing-tls'), { restart: async () => {} }).adopt({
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
    answers: { 'visor-lab.local': ['10.0.1.30'], 'visor-lab-2.local': ['10.0.1.31'] },
  });

  expect(await service.checkName('lab')).toEqual({ available: false, suggestion: 'lab-3' });
  expect(await service.checkName('tower')).toEqual({ available: true });
  await expect(service.setName('lab')).rejects.toThrow('taken');
  await expect(service.checkName('Not Valid')).rejects.toThrow('lower case');
});

test("this machine's own answer doesn't make its name taken", async () => {
  const { service } = fixture({ answers: { 'visor-lab.local': ['10.0.1.20'] } });

  await service.setEnabled(true);

  expect(await service.checkName('lab')).toEqual({ available: true });
});

test('renaming shares again under the new name, and a linked instance keeps its name but may take its own address', async () => {
  const { service, shared } = fixture();

  await service.setEnabled(true);

  expect((await service.setName('tower')).hostname).toBe('visor-tower.local');
  expect(shared.at(-1)).toEqual({ address: '10.0.1.20', hostname: 'visor-tower.local' });

  // The group knows this one by its network name, which it keeps.
  const named = fixture({ linked: true, linkedAddress: 'https://visor-lab-mac.local:3141' });

  await expect(named.service.setName('tower')).rejects.toThrow('knows this instance as');
  // Settings says so before the owner types one.
  expect((await named.service.view()).nameLocked).toContain('visor-lab-mac.local');
  // Its own address is where phones and sign-in go, which the group never reaches it by.
  expect((await named.service.setOwnAddress('https://lab.home.example')).url).toBe(
    'https://lab.home.example',
  );
  expect((await named.service.setOwnAddress(null)).url).toBe('https://visor-lab-mac.local:3141');
});

test('the proxy address a group knew this instance by stays its own once the group is gone', async () => {
  const rows = createMemorySecretRows();
  const linked = fixture({ rows, linked: true, linkedAddress: 'https://lab.home.example' });

  await linked.service.setEnabled(true);
  // While that group reaches it there, Settings shows it as this one's own, and it stays.
  expect(await linked.service.view()).toMatchObject({
    url: 'https://lab.home.example',
    ownAddress: 'https://lab.home.example',
    addressFromGroup: true,
  });
  await expect(linked.service.setOwnAddress(null)).rejects.toThrow("stays while it's linked");
  linked.service.close();

  // Linked again from Nearby, the group knows it by its network name.
  const again = fixture({ rows, linked: true, linkedAddress: 'https://visor-lab-mac.local:3141' });
  const view = await again.service.setEnabled(true);

  expect(view).toMatchObject({
    url: 'https://lab.home.example',
    ownAddress: 'https://lab.home.example',
  });
  // Cleared, it goes back to where this group reaches it.
  expect((await again.service.setOwnAddress(null)).url).toBe('https://visor-lab-mac.local:3141');
  await again.service.setOwnAddress('https://lab.home.example');
  expect(await again.service.trustedOrigins()).toEqual([
    'https://lab.home.example',
    'https://visor-lab-mac.local:3141',
  ]);
  again.service.close();

  // A network name is the group's to know, never the owner's own address.
  const named = fixture({ linked: true, linkedAddress: 'https://visor-lab-mac.local:3141' });

  expect((await named.service.setEnabled(true)).ownAddress).toBeUndefined();
  named.service.close();
});

test("a linked rename the group's holder won't sign is refused, and sharing stays under the old name", async () => {
  const told: (string | undefined)[] = [];

  const linked = fixture({
    linked: true,
    linkedAddress: 'https://lab.home.example',
    groupAuthority: {
      holder: 'https://visor-den.local:3141',
      certificate: createAuthority('Visor on Den').certificate,
    },
    ask: async () => {
      throw new Error('Ask for your own network name.');
    },
    tellGroup: async () => {
      told.push(linked.service.hostname());
    },
  });

  await linked.service.setEnabled(true);

  await expect(linked.service.setName('tower')).rejects.toThrow('keeps its current name');
  // It told the group the new name before asking for its certificate.
  expect(told).toEqual(['visor-tower.local']);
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
  // Beside it goes the network name, where another Visor links it by code.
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

  // A profile with its own files shares at launch as it always has, until turned off.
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

  // The next backend, on the same profile.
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
    tools: {
      platform: 'linux',
      which: () => undefined,
      run: async () => '',
      stopMatching: () => {},
    },
    discoverAddress: async () => address,
    exists: async () => false,
    listenBootstrap: () => ({ stop: () => undefined }),
    watchMs: 10,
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

  // The fingerprint rides in the QR, read off this screen, not only on the plain HTTP page.
  expect(phone.url).toMatch(
    /^http:\/\/visor-lab-mac\.local:3140\/phone\?code=[\w-]+&ca=[0-9a-f]{64}$/,
  );
  expect(new URL(phone.url).searchParams.get('ca')).toBe(authority?.sha256 ?? '');
  expect(phone.fingerprint).toBe(authority?.sha256 ?? '');
  expect(phone.svg).toStartWith('<svg');
  service.close();
});

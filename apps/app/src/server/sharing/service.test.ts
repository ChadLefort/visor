import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '@/server/database/secret-rows';
import type { SharingOptions, SharingStatus } from '@/server/local-backend/sharing/sharing-runtime';

import type { SharingControl } from './listener';
import type { MdnsTools } from './mdns';
import { createSharingService } from './service';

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
  control = fakeControl(),
  rows = createMemorySecretRows(),
} = {}) => {
  const asked: string[][] = [];

  const tools: MdnsTools = {
    platform: 'darwin',
    which: () => undefined,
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
    instanceName: async () => 'Mac M3',
    linked: () => linked,
    tools,
    discoverAddress: async () => '10.0.1.20',
    exists: async () => ownFiles,
  });

  return { service, rows, asked, shared: control.shared };
};

test('sharing starts off, named for the instance, and turns on under visor-<name>.local', async () => {
  const { service, shared } = fixture();

  expect(await service.view()).toMatchObject({
    available: true,
    enabled: false,
    state: 'off',
    name: 'm3',
    hostname: 'visor-m3.local',
    certificate: 'visor',
    publishing: 'bonjour',
  });

  const view = await service.setEnabled(true);

  expect(view).toMatchObject({
    enabled: true,
    state: 'advertising',
    url: 'https://visor-m3.local:3141',
  });
  expect(shared).toEqual([{ address: '10.0.1.20', hostname: 'visor-m3.local' }]);
  expect((await service.setEnabled(false)).enabled).toBe(false);
});

test("Visor's own authority issues the certificate, keeping it until the name changes", async () => {
  const { service, rows } = fixture();
  const first = await service.serverCertificate('visor-m3.local');
  const again = await service.serverCertificate('visor-m3.local');
  const renamed = await service.serverCertificate('visor-tower.local');
  const stored = (await rows('sharing-tls').read()) as { authority: { certificate: string } };
  const authority = new X509Certificate(stored.authority.certificate);

  expect(again).toEqual(first);
  expect(renamed.cert).not.toBe(first.cert);
  expect(authority.subject).toContain('CN=Visor on Mac M3');
  expect(new X509Certificate(renamed.cert).checkIssued(authority)).toBe(true);
  expect(new X509Certificate(renamed.cert).subjectAltName).toBe('DNS:visor-tower.local');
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

test('a name another device answers for is taken, and the next free one is offered', async () => {
  const { service } = fixture({
    answers: { 'visor-m3.local': ['10.0.1.30'], 'visor-m3-2.local': ['10.0.1.31'] },
  });

  expect(await service.checkName('m3')).toEqual({ available: false, suggestion: 'm3-3' });
  expect(await service.checkName('tower')).toEqual({ available: true });
  await expect(service.setName('m3')).rejects.toThrow('taken');
  await expect(service.checkName('Not Valid')).rejects.toThrow('lower case');
});

test("this machine's own answer doesn't make its name taken", async () => {
  const { service } = fixture({ answers: { 'visor-m3.local': ['10.0.1.20'] } });

  await service.setEnabled(true);

  expect(await service.checkName('m3')).toEqual({ available: true });
});

test('renaming shares again under the new name, and a linked instance keeps its name', async () => {
  const { service, shared } = fixture();

  await service.setEnabled(true);

  expect((await service.setName('tower')).hostname).toBe('visor-tower.local');
  expect(shared.at(-1)).toEqual({ address: '10.0.1.20', hostname: 'visor-tower.local' });
  await expect(fixture({ linked: true }).service.setName('tower')).rejects.toThrow('Leave');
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
    (await fresh.service.fromControl({ address: '10.0.1.20', hostname: 'visor-cake.local' }, false))
      .url,
  ).toBe('https://visor-cake.local:3141');
  expect((await fresh.service.view()).name).toBe('cake');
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
  expect(restarted.shared).toEqual([{ address: '10.0.1.20', hostname: 'visor-m3.local' }]);
});

test('without a backend, sharing is unavailable', async () => {
  const rows = createMemorySecretRows();

  const service = createSharingService({
    row: rows('sharing'),
    certificates: rows('sharing-tls'),
    root: '/fixture/profile',
    instanceName: async () => undefined,
    linked: () => false,
    discoverAddress: async () => '10.0.1.20',
    exists: async () => false,
  });

  expect((await service.view()).available).toBe(false);
  await expect(service.setEnabled(true)).rejects.toThrow("can't share");
});

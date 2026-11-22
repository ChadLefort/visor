import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { createCertificates } from './certificates';
import { createGroupCertificates, type GroupAuthority } from './group';

const CAKE = 'https://cake.home.example';
const M3 = 'https://m3.home.example';
const STUDIO = 'https://visor-studio.local:3141';

type Instance = {
  certificates: ReturnType<typeof createCertificates>;
  restarts: string[];
  group: ReturnType<typeof createGroupCertificates>;
};

const instance = async ({
  hostname,
  label,
  self,
  ownFiles = false,
  authority = () => undefined,
  ask,
  now = () => Date.now(),
}: {
  hostname: string;
  label: string;
  self: string;
  ownFiles?: boolean;
  authority?: () => GroupAuthority | undefined;
  ask?: (holder: string, body: unknown) => Promise<unknown>;
  now?: () => number;
}): Promise<Instance> => {
  const restarts: string[] = [];

  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'), {
    restart: async () => {
      restarts.push(hostname);
    },
  });

  const listener = {
    current: () => ({ address: '10.0.1.20', hostname }),
    ownFiles: async () => ownFiles,
  } as never;

  await certificates.server(hostname, label);

  return {
    certificates,
    restarts,
    group: createGroupCertificates({
      certificates,
      listener,
      ask,
      authority,
      self: () => self,
      members: () => [CAKE, M3, STUDIO],
      now,
    }),
  };
};

const issuedBy = (certificate: string, authority: string) =>
  new X509Certificate(certificate).checkIssued(new X509Certificate(authority));

// Cake leads and holds the group's authority while it serves the owner's own certificate files.
const cakeHolding = async () => {
  const ref: { held?: GroupAuthority } = {};

  const cake = await instance({
    hostname: 'visor-cake.local',
    label: 'Visor on Cake',
    self: CAKE,
    ownFiles: true,
    authority: () => ref.held,
  });

  ref.held = { holder: CAKE, certificate: (await cake.certificates.existing())?.certificate ?? '' };

  return { cake, authority: () => ref.held };
};

test('a member behind a proxy takes its certificate from the holder, which serves its own files', async () => {
  const { cake, authority } = await cakeHolding();

  const m3 = await instance({
    hostname: 'visor-m3.local',
    label: 'Visor on Mac M3',
    self: M3,
    authority,
    ask: (_holder, body) => cake.group.sign(M3, body),
  });

  // Its first certificate is from its own authority, until it asks the group's.
  expect((await m3.group.issuing())?.holder).toBeUndefined();
  await m3.group.keep();

  const issuing = await m3.group.issuing();
  const served = await m3.certificates.server('visor-m3.local', 'Visor on Mac M3');

  expect(issuing).toEqual({ certificate: authority()?.certificate ?? '', holder: CAKE });
  expect(issuedBy(served.certificate, issuing?.certificate ?? '')).toBe(true);
  expect(m3.restarts).toEqual(['visor-m3.local']);

  // Kept until it nears its end.
  await m3.group.keep();
  expect(m3.restarts).toHaveLength(1);
});

test('the holder signs only names that are the member’s own', async () => {
  const { cake } = await cakeHolding();

  const ask = (hostname: string, member = M3) =>
    cake.group.sign(member, { publicKey: 'AAAA', hostname });

  // Another member's address, the holder's own name, or another name for a .local member.
  await expect(ask('visor-studio.local')).rejects.toThrow('your own');
  await expect(ask('visor-cake.local')).rejects.toThrow('your own');
  await expect(ask('visor-other.local', STUDIO)).rejects.toThrow('your own');
  await expect(ask('m3.home.example')).rejects.toThrow('your own');
});

test("an instance that doesn't hold the group's authority signs nothing", async () => {
  const { authority } = await cakeHolding();

  const m3 = await instance({
    hostname: 'visor-m3.local',
    label: 'Visor on Mac M3',
    self: M3,
    authority,
  });

  await expect(
    m3.group.sign(STUDIO, { publicKey: 'AAAA', hostname: 'visor-studio.local' }),
  ).rejects.toThrow("doesn't hold");
});

test("a certificate from an authority other than the group's is refused, and asked again later", async () => {
  const { authority } = await cakeHolding();
  const stranger = await instance({ hostname: 'visor-x.local', label: 'Elsewhere', self: STUDIO });
  let clock = 1_000_000;
  let asked = 0;

  const m3 = await instance({
    hostname: 'visor-m3.local',
    label: 'Visor on Mac M3',
    self: M3,
    authority,
    now: () => clock,
    ask: async (_holder, body) => {
      asked += 1;

      return stranger.certificates.sign(
        Buffer.from((body as { publicKey: string }).publicKey, 'base64'),
        'visor-m3.local',
      );
    },
  });

  await m3.group.keep();
  await m3.group.keep();
  expect(asked).toBe(1);
  expect((await m3.group.issuing())?.holder).toBeUndefined();

  clock += 2 * 60_000;
  await m3.group.keep();
  expect(asked).toBe(2);
});

test("leaving goes back to the instance's own authority", async () => {
  const { cake, authority } = await cakeHolding();

  const m3 = await instance({
    hostname: 'visor-m3.local',
    label: 'Visor on Mac M3',
    self: M3,
    authority,
    ask: (_holder, body) => cake.group.sign(M3, body),
  });

  await m3.group.keep();
  await m3.certificates.leave();

  expect((await m3.group.issuing())?.holder).toBeUndefined();
  expect(await m3.certificates.held()).toBeUndefined();
});

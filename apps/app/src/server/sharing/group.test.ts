import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { createCertificates } from './certificates';
import { createGroupCertificates, type GroupAuthority } from './group';

const STUDIO = 'https://studio.home.example';
const LAB = 'https://lab.home.example';
const DEN = 'https://visor-den.local:3141';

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
      members: () => [STUDIO, LAB, DEN],
      now,
    }),
  };
};

const issuedBy = (certificate: string, authority: string) =>
  new X509Certificate(certificate).checkIssued(new X509Certificate(authority));

// Studio leads and holds the group's authority while it serves the owner's own certificate files.
const studioHolding = async () => {
  const ref: { held?: GroupAuthority } = {};

  const studio = await instance({
    hostname: 'visor-studio.local',
    label: 'Visor on Studio',
    self: STUDIO,
    ownFiles: true,
    authority: () => ref.held,
  });

  ref.held = {
    holder: STUDIO,
    certificate: (await studio.certificates.existing())?.certificate ?? '',
  };

  return { studio, authority: () => ref.held };
};

test('a member behind a proxy takes its certificate from the holder, which serves its own files', async () => {
  const { studio, authority } = await studioHolding();

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority,
    ask: (_holder, body) => studio.group.sign(LAB, body),
  });

  // Its first certificate is from its own authority, until it asks the group's.
  expect((await lab.group.issuing())?.holder).toBeUndefined();
  await lab.group.keep();

  const issuing = await lab.group.issuing();
  const served = await lab.certificates.server('visor-lab.local', 'Visor on Lab Mac');

  expect(issuing).toEqual({ certificate: authority()?.certificate ?? '', holder: STUDIO });
  expect(issuedBy(served.certificate, issuing?.certificate ?? '')).toBe(true);
  expect(lab.restarts).toEqual(['visor-lab.local']);

  // Kept until it nears its end.
  await lab.group.keep();
  expect(lab.restarts).toHaveLength(1);
});

test('the holder signs only names that are the member’s own', async () => {
  const { studio } = await studioHolding();

  const ask = (hostname: string, member = LAB) =>
    studio.group.sign(member, { publicKey: 'AAAA', hostname });

  // Another member's address, the holder's own name, or another name for a .local member.
  await expect(ask('visor-den.local')).rejects.toThrow('your own');
  await expect(ask('visor-studio.local')).rejects.toThrow('your own');
  await expect(ask('visor-other.local', DEN)).rejects.toThrow('your own');
  await expect(ask('lab.home.example')).rejects.toThrow('your own');
});

test("an instance that doesn't hold the group's authority signs nothing", async () => {
  const { authority } = await studioHolding();

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority,
  });

  await expect(
    lab.group.sign(DEN, { publicKey: 'AAAA', hostname: 'visor-den.local' }),
  ).rejects.toThrow("doesn't hold");
});

test("a certificate from an authority other than the group's is refused, and asked again later", async () => {
  const { authority } = await studioHolding();
  const stranger = await instance({ hostname: 'visor-x.local', label: 'Elsewhere', self: DEN });
  let clock = 1_000_000;
  let asked = 0;

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority,
    now: () => clock,
    ask: async (_holder, body) => {
      asked += 1;

      return stranger.certificates.sign(
        Buffer.from((body as { publicKey: string }).publicKey, 'base64'),
        'visor-lab.local',
      );
    },
  });

  await lab.group.keep();
  await lab.group.keep();
  expect(asked).toBe(1);
  expect((await lab.group.issuing())?.holder).toBeUndefined();

  clock += 2 * 60_000;
  await lab.group.keep();
  expect(asked).toBe(2);
});

test("leaving goes back to the instance's own authority", async () => {
  const { studio, authority } = await studioHolding();

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority,
    ask: (_holder, body) => studio.group.sign(LAB, body),
  });

  await lab.group.keep();
  await lab.certificates.leave();

  expect((await lab.group.issuing())?.holder).toBeUndefined();
  expect(await lab.certificates.held()).toBeUndefined();
});

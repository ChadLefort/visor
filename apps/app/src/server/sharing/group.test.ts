import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { UNCONSTRAINED_AUTHORITY } from '~/server/link/unconstrained-authority.fixture';

import { createAuthority } from './authority';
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
  hosts = {},
  confirmed = () => undefined,
  now = () => Date.now(),
  announce,
}: {
  hostname: string;
  label: string;
  self: string;
  ownFiles?: boolean;
  authority?: () => GroupAuthority | undefined;
  ask?: (holder: string, body: unknown) => Promise<unknown>;
  /** The `.local` name each member behind another address registered with the group. */
  hosts?: Record<string, string>;
  confirmed?: () => string | undefined;
  now?: () => number;
  /** What the group hears when this one tells it a new name. */
  announce?: (hostname: string) => Promise<void>;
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
      memberHost: (url) => hosts[url],
      confirmed: async () => confirmed(),
      now,
      announce,
    }),
  };
};

const issuedBy = (certificate: string, authority: string) =>
  new X509Certificate(certificate).checkIssued(new X509Certificate(authority));

const studioHolding = async (hosts: Record<string, string> = { [LAB]: 'visor-lab.local' }) => {
  const ref: { held?: GroupAuthority } = {};

  const studio = await instance({
    hostname: 'visor-studio.local',
    label: 'Visor on Studio',
    self: STUDIO,
    ownFiles: true,
    authority: () => ref.held,
    hosts,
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

  const own = await lab.certificates.server('visor-lab.local', 'Visor on Lab Mac');

  await lab.group.keep();

  const issuing = await lab.group.issuing();
  const served = await lab.certificates.server('visor-lab.local', 'Visor on Lab Mac');

  // For the key it served with, so a frame that pinned it still reaches it.
  expect(served.privateKey).toBe(own.privateKey);

  expect(issuing).toEqual({ certificate: authority()?.certificate ?? '', holder: STUDIO });
  expect(issuedBy(served.certificate, issuing?.certificate ?? '')).toBe(true);
  expect(lab.restarts).toEqual(['visor-lab.local']);

  // Kept until it nears its end.
  await lab.group.keep();
  expect(lab.restarts).toHaveLength(1);
});

test('a member renames by telling the group first, so the holder signs the new name under the same authority', async () => {
  const hosts: Record<string, string> = { [LAB]: 'visor-lab.local' };
  const { studio, authority } = await studioHolding(hosts);

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority,
    ask: (_holder, body) => studio.group.sign(LAB, body),
    announce: async (hostname) => {
      hosts[LAB] = hostname;
    },
  });

  await lab.group.keep();
  await lab.group.rename('visor-tower.local');

  expect(await lab.certificates.issuing('visor-tower.local')).toEqual({
    certificate: authority()?.certificate ?? '',
    holder: STUDIO,
  });
  // Nothing served the old name with another authority on the way.
  expect(lab.restarts).toEqual(['visor-lab.local']);
});

test("a rename the holder hasn't heard of is refused, and the old name keeps the group's certificate", async () => {
  const { studio, authority } = await studioHolding();

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority,
    ask: (_holder, body) => studio.group.sign(LAB, body),
    announce: async () => {},
  });

  await lab.group.keep();

  await expect(lab.group.rename('visor-tower.local')).rejects.toThrow('keeps its current name');
  expect(await lab.certificates.issuing('visor-lab.local')).toEqual({
    certificate: authority()?.certificate ?? '',
    holder: STUDIO,
  });
});

test("a rename waits while the group's new authority waits on the owner", async () => {
  const { studio, authority } = await studioHolding();
  let current = authority();

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority: () => current,
    ask: (_holder, body) => studio.group.sign(LAB, body),
    announce: async () => {},
  });

  await lab.group.keep();
  current = { holder: STUDIO, certificate: createAuthority('Visor on Annex').certificate };

  await expect(lab.group.rename('visor-tower.local')).rejects.toThrow('new certificates first');
});

test('the holder signs only names that are the member’s own', async () => {
  const { studio } = await studioHolding();

  const ask = (hostname: string, member = LAB) =>
    studio.group.sign(member, { publicKey: 'AAAA', hostname });

  // Another member's address, the holder's own name, another name for a .local member, and any
  // name but the one a member behind another address registered, like a NAS on the same network.
  await expect(ask('visor-den.local')).rejects.toThrow('your own');
  await expect(ask('visor-studio.local')).rejects.toThrow('your own');
  await expect(ask('visor-other.local', DEN)).rejects.toThrow('your own');
  await expect(ask('lab.home.example')).rejects.toThrow('your own');
  await expect(ask('nas.local')).rejects.toThrow('your own');
  await expect(ask('visor-lab.local', 'https://den.home.example')).rejects.toThrow('your own');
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

test('a changed group authority is neither asked for nor served until the owner confirms its fingerprint', async () => {
  const { studio, authority } = await studioHolding();
  const next = await instance({ hostname: 'visor-next.local', label: 'Visor on Next', self: DEN });
  const nextAuthority = (await next.certificates.existing())?.certificate ?? '';
  const group: { now: GroupAuthority | undefined; confirmed?: string } = { now: authority() };
  let asked = 0;

  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    authority: () => group.now,
    confirmed: () => group.confirmed,
    ask: async (holder, body) => {
      asked += 1;

      return holder === STUDIO
        ? studio.group.sign(LAB, body)
        : next.certificates.sign(
            Buffer.from((body as { publicKey: string }).publicKey, 'base64'),
            'visor-lab.local',
          );
    },
  });

  // The first certificate, taken as the owner links, waits on nobody.
  await lab.group.keep();
  expect(await lab.group.awaitingOwner()).toBeUndefined();
  expect(asked).toBe(1);

  group.now = { holder: DEN, certificate: nextAuthority };
  await lab.group.keep();
  await lab.group.adopt(DEN);

  const waiting = await lab.group.awaitingOwner();

  expect(asked).toBe(1);
  expect(waiting).toEqual({
    holder: DEN,
    fingerprint: new X509Certificate(nextAuthority).fingerprint256,
    previous: new X509Certificate(authority()?.certificate ?? '').fingerprint256,
  });
  expect((await lab.group.issuing())?.holder).toBe(STUDIO);

  group.confirmed = waiting?.fingerprint;
  await lab.group.keep();
  expect((await lab.group.issuing())?.holder).toBe(DEN);
  expect(await lab.group.awaitingOwner()).toBeUndefined();
});

test('a certificate under an authority that could vouch for any site is refused', async () => {
  const lab = await instance({
    hostname: 'visor-lab.local',
    label: 'Visor on Lab Mac',
    self: LAB,
    ask: async () => ({ certificate: UNCONSTRAINED_AUTHORITY, authority: UNCONSTRAINED_AUTHORITY }),
  });

  await expect(lab.group.adopt(STUDIO)).rejects.toThrow("didn't check out");
  expect(await lab.certificates.held()).toBeUndefined();
});

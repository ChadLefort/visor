import { expect, test } from 'bun:test';
import { X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { createCertificates } from './certificates';
import { createGroupCertificates } from './group';

const listenerAt = (hostname: string) => {
  const restarts: string[] = [];

  return {
    restarts,
    listener: {
      current: () => ({ address: '10.0.1.20', hostname }),
      ownFiles: async () => false,
      restart: async () => {
        restarts.push(hostname);
      },
    } as never,
  };
};

const instance = async (
  hostname: string,
  label: string,
  ask?: (holder: string, body: unknown) => Promise<unknown>,
) => {
  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'));
  const { listener, restarts } = listenerAt(hostname);

  await certificates.server(hostname, label);

  return {
    certificates,
    restarts,
    group: createGroupCertificates({ certificates, listener, ask }),
  };
};

test("a member takes its certificate from the holder's authority, for its own name only", async () => {
  const m3 = await instance('visor-m3.local', 'Visor on Mac M3');

  const cake = await instance('visor-cake.local', 'Visor on Cake', (_holder, body) =>
    m3.group.sign('https://visor-cake.local:3141', body),
  );

  await cake.group.adopt('https://visor-m3.local:3141');

  const issuing = await cake.group.issuing();
  const held = await cake.certificates.server('visor-cake.local', 'Visor on Cake');

  expect(issuing?.holder).toBe('https://visor-m3.local:3141');
  expect(issuing?.certificate).toBe((await m3.group.issuing())?.certificate);
  expect(
    new X509Certificate(held.certificate).checkIssued(
      new X509Certificate(issuing?.certificate ?? ''),
    ),
  ).toBe(true);
  expect(cake.restarts).toEqual(['visor-cake.local']);

  // Nobody gets a certificate for another member's name, and a member doesn't sign for others.
  await expect(
    m3.group.sign('https://visor-cake.local:3141', {
      publicKey: 'AAAA',
      hostname: 'visor-m3.local',
    }),
  ).rejects.toThrow('your own');
  await expect(
    cake.group.sign('https://visor-studio.local:3141', {
      publicKey: 'AAAA',
      hostname: 'visor-studio.local',
    }),
  ).rejects.toThrow("doesn't hold");
});

test("leaving goes back to the instance's own authority", async () => {
  const m3 = await instance('visor-m3.local', 'Visor on Mac M3');

  const cake = await instance('visor-cake.local', 'Visor on Cake', (_holder, body) =>
    m3.group.sign('https://visor-cake.local:3141', body),
  );

  await cake.group.adopt('https://visor-m3.local:3141');
  await cake.certificates.leave();

  expect((await cake.group.issuing())?.holder).toBeUndefined();
  expect(await cake.certificates.holder()).toBeUndefined();
});

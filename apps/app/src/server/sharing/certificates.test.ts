import { expect, test } from 'bun:test';
import { createHash, X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createAuthority, issueOwnLeaf, keyFingerprint } from './authority';
import { createCertificates } from './certificates';

test('an authority that no longer reads is never written over', async () => {
  const row = createMemorySecretRows()('sharing-tls');
  const damaged = { authority: { certificate: 42 } };

  await row.write(damaged);

  const certificates = createCertificates(row, { restart: async () => {}, now: Date.now });

  await expect(certificates.authority('Lab Mac')).rejects.toThrow(
    "certificates in this profile can't be read",
  );
  await expect(certificates.server('visor-lab.local', 'Lab Mac')).rejects.toThrow(
    "certificates in this profile can't be read",
  );
  expect(await certificates.existing()).toBeUndefined();
  expect(await row.read()).toEqual(damaged);
});

const DAY_MS = 86_400_000;

test("this server's certificates keep one key through renewals and renames, which frames pin", async () => {
  let now = Date.parse('2026-01-01T00:00:00Z');

  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'), {
    restart: async () => {},
    now: () => now,
  });

  const first = await certificates.server('visor-lab.local', 'Lab Mac');

  now += 380 * DAY_MS;

  const renewed = await certificates.server('visor-lab.local', 'Lab Mac');
  const renamed = await certificates.server('visor-den.local', 'Lab Mac');

  expect(renewed.certificate).not.toBe(first.certificate);
  expect(renamed.hostname).toBe('visor-den.local');
  expect(new Set([first, renewed, renamed].map((leaf) => leaf.privateKey))).toEqual(
    new Set([first.privateKey]),
  );
  expect(await certificates.serverKey()).toBe(first.privateKey);

  const spki = new X509Certificate(renamed.certificate).publicKey.export({
    type: 'spki',
    format: 'der',
  });

  expect(keyFingerprint(first.privateKey)).toBe(createHash('sha256').update(spki).digest('hex'));
});

test('a profile from before the key was kept goes on with the key it serves with', async () => {
  const row = createMemorySecretRows()('sharing-tls');
  const certificates = createCertificates(row, { restart: async () => {}, now: Date.now });
  const served = await certificates.server('visor-lab.local', 'Lab Mac');
  const { key: _kept, ...before } = (await row.read()) as Record<string, unknown>;

  await row.write(before);

  expect(await certificates.serverKey()).toBe(served.privateKey);
  expect((await certificates.server('visor-lab.local', 'Lab Mac')).certificate).toBe(
    served.certificate,
  );
});

test('a profile with no certificates yet makes its authority once', async () => {
  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'), {
    restart: async () => {},
    now: Date.now,
  });

  const first = await certificates.authority('Lab Mac');

  expect((await certificates.authority('Lab Mac')).fingerprint).toBe(first.fingerprint);
  expect((await certificates.existing())?.fingerprint).toBe(first.fingerprint);
});

test("the instance's own certificate is renewed once the group's no longer serves its name", async () => {
  let now = Date.parse('2026-01-01T00:00:00Z');

  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'), {
    restart: async () => {},
    now: () => now,
  });

  await certificates.server('visor-lab.local', 'Lab Mac');
  now += 100 * DAY_MS;

  const group = createAuthority('Visor on Den', now);
  const hostname = 'visor-lab.local';

  await certificates.take({
    authority: group.certificate,
    holder: 'https://visor-den.local:3141',
    leaf: { ...issueOwnLeaf(group, { hostname, now }), hostname },
  });

  now += 280 * DAY_MS;
  expect(await certificates.renewalDue(hostname)).toBe(false);
  expect(await certificates.renewalDue('visor-tower.local')).toBe(true);

  now += 100 * DAY_MS;
  expect(await certificates.renewalDue(hostname)).toBe(false);

  now += 20 * DAY_MS;
  expect(await certificates.renewalDue(hostname)).toBe(true);

  await certificates.server(hostname, 'Lab Mac');
  expect(await certificates.renewalDue(hostname)).toBe(false);
});

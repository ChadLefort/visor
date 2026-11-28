import { expect, test } from 'bun:test';
import { createHash, X509Certificate } from 'node:crypto';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { keyFingerprint } from './authority';
import { createCertificates, UnreadableCertificatesError } from './certificates';

test('an authority that no longer reads is never written over', async () => {
  const row = createMemorySecretRows()('sharing-tls');
  const damaged = { authority: { certificate: 42 } };

  await row.write(damaged);

  const certificates = createCertificates(row, { restart: async () => {} });

  await expect(certificates.authority('Lab Mac')).rejects.toBeInstanceOf(
    UnreadableCertificatesError,
  );
  await expect(certificates.server('visor-lab.local', 'Lab Mac')).rejects.toBeInstanceOf(
    UnreadableCertificatesError,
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

  // Within a month of its end, so it's issued again.
  now += 380 * DAY_MS;

  const renewed = await certificates.server('visor-lab.local', 'Lab Mac');
  const renamed = await certificates.server('visor-den.local', 'Lab Mac');

  expect(renewed.certificate).not.toBe(first.certificate);
  expect(renamed.hostname).toBe('visor-den.local');
  expect(new Set([first, renewed, renamed].map((leaf) => leaf.privateKey))).toEqual(
    new Set([first.privateKey]),
  );
  expect(await certificates.serverKey()).toBe(first.privateKey);

  // What a frame hashes: the served certificate's key, as SPKI DER.
  const spki = new X509Certificate(renamed.certificate).publicKey.export({
    type: 'spki',
    format: 'der',
  });

  expect(keyFingerprint(first.privateKey)).toBe(createHash('sha256').update(spki).digest('hex'));
});

test('a profile from before the key was kept goes on with the key it serves with', async () => {
  const row = createMemorySecretRows()('sharing-tls');
  const certificates = createCertificates(row, { restart: async () => {} });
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
  });

  const first = await certificates.authority('Lab Mac');

  expect((await certificates.authority('Lab Mac')).fingerprint).toBe(first.fingerprint);
  expect((await certificates.existing())?.fingerprint).toBe(first.fingerprint);
});

import { expect, test } from 'bun:test';

import { createMemorySecretRows } from '@/server/database/secret-rows';

import { createCertificates, UnreadableCertificatesError } from './certificates';

test('an authority that no longer reads is never written over', async () => {
  const row = createMemorySecretRows()('sharing-tls');
  const damaged = { authority: { certificate: 42 } };

  await row.write(damaged);

  const certificates = createCertificates(row, { restart: async () => {} });

  await expect(certificates.authority('Mac M3')).rejects.toBeInstanceOf(
    UnreadableCertificatesError,
  );
  await expect(certificates.server('visor-m3.local', 'Mac M3')).rejects.toBeInstanceOf(
    UnreadableCertificatesError,
  );
  expect(await certificates.existing()).toBeUndefined();
  expect(await row.read()).toEqual(damaged);
});

test('a profile with no certificates yet makes its authority once', async () => {
  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'), {
    restart: async () => {},
  });

  const first = await certificates.authority('Mac M3');

  expect((await certificates.authority('Mac M3')).fingerprint).toBe(first.fingerprint);
  expect((await certificates.existing())?.fingerprint).toBe(first.fingerprint);
});

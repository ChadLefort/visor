import { expect, test } from 'bun:test';

import { createMemorySecretRows } from '@/server/database/secret-rows';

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

test('a profile with no certificates yet makes its authority once', async () => {
  const certificates = createCertificates(createMemorySecretRows()('sharing-tls'), {
    restart: async () => {},
  });

  const first = await certificates.authority('Lab Mac');

  expect((await certificates.authority('Lab Mac')).fingerprint).toBe(first.fingerprint);
  expect((await certificates.existing())?.fingerprint).toBe(first.fingerprint);
});

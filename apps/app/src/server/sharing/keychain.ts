import { createHash, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { capture } from '@/server/processes/capture';

/** Runs `/usr/bin/security` and says whether it succeeded. Tests pass a fake. */
export type Security = (args: string[]) => Promise<boolean>;

// macOS asks for the owner's password or Touch ID, so this waits for them.
const PROMPT_MS = 5 * 60_000;

export const runSecurity: Security = async (args) =>
  (
    await capture(['/usr/bin/security', ...args], {
      env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', HOME: homedir() },
      timeout: PROMPT_MS,
      maxBuffer: 65_536,
    })
  ).ok;

const LOGIN_KEYCHAIN = () => join(homedir(), 'Library/Keychains/login.keychain-db');

// `security` reads the certificate from a file, which lives only as long as the command.
const withCertificateFile = async <T>(der: Uint8Array, use: (path: string) => Promise<T>) => {
  const path = join(tmpdir(), `visor-authority-${randomUUID()}.cer`);

  await Bun.write(path, der);

  try {
    return await use(path);
  } finally {
    await rm(path, { force: true });
  }
};

/**
 * Adds Visor's authority to the owner's login keychain, trusted as a root, which macOS asks the
 * owner to allow. Never the system keychain.
 */
export const trustOnMac = (der: Uint8Array, security: Security = runSecurity) =>
  withCertificateFile(der, (path) =>
    security(['add-trusted-cert', '-r', 'trustRoot', '-k', LOGIN_KEYCHAIN(), path]),
  );

/** Takes Visor's authority's trust and the certificate itself back out of the login keychain. */
export const untrustOnMac = (der: Uint8Array, security: Security = runSecurity) =>
  withCertificateFile(der, async (path) => {
    const untrusted = await security(['remove-trusted-cert', path]);
    const sha1 = createHash('sha1').update(der).digest('hex').toUpperCase();

    return (await security(['delete-certificate', '-Z', sha1, LOGIN_KEYCHAIN()])) && untrusted;
  });

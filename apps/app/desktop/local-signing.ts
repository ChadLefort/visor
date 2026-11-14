// A self-signed code-signing identity made on this Mac, so the apps a checkout installs keep one
// designated requirement, the identifier and this certificate, and macOS keeps their permissions
// from build to build. Ad hoc signatures name the code's hash, which every build changes.
//
// The identity lives in a keychain file of its own, never on the search list, beside the random
// password that unlocks it. An install over SSH, where the login keychain is locked and no dialog
// can be answered, unlocks it and hands it to codesign by path. The key is imported for codesign
// alone, which is what lets codesign use it without asking.
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { capture } from '../src/server/processes/capture';
import type { SigningIdentity } from './codesign';
import { SYSTEM_PATH } from './identity';

export const LOCAL_SIGNING_NAME = 'Visor Local Signing';
export const LOCAL_SIGNING_COMMAND = 'bun run desktop:signing';

const SECURITY = '/usr/bin/security';
// macOS's LibreSSL, whose PKCS #12 defaults `security import` reads.
const OPENSSL = '/usr/bin/openssl';
const CODESIGN = '/usr/bin/codesign';
const VALID_DAYS = 3650;

export type CommandRun = (
  command: string[],
  input?: string,
) => Promise<{ code: number; stdout: string; stderr: string }>;

export const runCommand =
  (home: string): CommandRun =>
  (command, input) =>
    capture(command, { env: { PATH: SYSTEM_PATH, HOME: home }, input });

export const localSigningPaths = (home: string) => {
  const folder = join(home, 'Library/Application Support', LOCAL_SIGNING_NAME);

  return {
    folder,
    keychain: join(folder, 'signing.keychain-db'),
    password: join(folder, 'keychain-password'),
  };
};

const exists = async (path: string) => {
  try {
    await lstat(path);

    return true;
  } catch (error) {
    if (isMissing(error)) return false;

    throw error;
  }
};

// Errors name the command and what it printed, never its arguments, which can hold the password.
const check = async (run: CommandRun, command: string[], what: string, input?: string) => {
  const result = await run(command, input);

  if (result.code !== 0) throw new Error(`${what} failed: ${result.stderr.trim().slice(0, 500)}`);

  return result.stdout;
};

const CERTIFICATE_CONFIG = `[req]
distinguished_name = name
prompt = no
x509_extensions = extensions
[name]
CN = ${LOCAL_SIGNING_NAME}
[extensions]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
`;

// Writes the key and certificate into `work` as a PKCS #12 bundle, which it returns.
const createCertificate = async (run: CommandRun, passwordFile: string, work: string) => {
  const [config, key, certificate, bundle] = [
    'certificate.cnf',
    'key.pem',
    'certificate.pem',
    'identity.p12',
  ].map((name) => join(work, name));

  await writeFile(config, CERTIFICATE_CONFIG, { mode: 0o600 });
  await check(
    run,
    [
      OPENSSL,
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      certificate,
      '-days',
      String(VALID_DAYS),
      '-config',
      config,
    ],
    'Creating the certificate',
  );
  await check(
    run,
    [
      OPENSSL,
      'pkcs12',
      '-export',
      '-inkey',
      key,
      '-in',
      certificate,
      '-name',
      LOCAL_SIGNING_NAME,
      '-out',
      bundle,
      '-passout',
      `file:${passwordFile}`,
      '-keypbe',
      'PBE-SHA1-3DES',
      '-certpbe',
      'PBE-SHA1-3DES',
      '-macalg',
      'sha1',
    ],
    'Packaging the certificate',
  );

  return bundle;
};

const createKeychain = async (run: CommandRun, keychain: string, password: string, p12: string) => {
  // Creating a keychain by path leaves the search list and the default keychain as they were.
  await check(
    run,
    [SECURITY, 'create-keychain', '-p', password, keychain],
    'Creating the keychain',
  );
  // No automatic lock, so a long build finds it still unlocked when it signs.
  await check(run, [SECURITY, 'set-keychain-settings', keychain], 'Setting up the keychain');
  await check(run, [SECURITY, 'unlock-keychain', '-p', password, keychain], 'Unlocking it');
  await check(
    run,
    [SECURITY, 'import', p12, '-k', keychain, '-P', password, '-f', 'pkcs12', '-T', CODESIGN],
    'Importing the identity',
  );
};

/** Removes the identity and its keychain; builds after it are signed ad hoc again. */
export const removeLocalIdentity = async (home: string, run: CommandRun) => {
  const { folder, keychain } = localSigningPaths(home);

  if (!(await exists(folder))) return false;

  if (await exists(keychain))
    await check(run, [SECURITY, 'delete-keychain', keychain], 'Deleting the keychain');

  await rm(folder, { recursive: true, force: true });

  return true;
};

/** Makes the identity once; `false` when it already exists. */
export const createLocalIdentity = async (home: string, run: CommandRun) => {
  const { folder, keychain, password: passwordFile } = localSigningPaths(home);

  if (await exists(folder)) return false;

  await mkdir(folder, { recursive: true, mode: 0o700 });

  try {
    const password = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('hex');

    await writeFile(passwordFile, password, { mode: 0o600, flag: 'wx' });

    // The key exists unencrypted only in a private temporary folder, gone once it's imported.
    const work = await mkdtemp(join(tmpdir(), 'visor-signing-'));

    try {
      await createKeychain(
        run,
        keychain,
        password,
        await createCertificate(run, passwordFile, work),
      );
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  } catch (error) {
    // Half an identity would fail every install, so a failed setup leaves none.
    await removeLocalIdentity(home, run).catch(() => undefined);
    throw error;
  }

  return true;
};

const IDENTITY_LINE = /^\s*\d+\) ([0-9A-F]{40}) "([^"]*)"(.*)$/;

const findIdentity = async (run: CommandRun, keychain: string) => {
  const listing = await check(
    run,
    [SECURITY, 'find-identity', '-p', 'codesigning', keychain],
    'Reading the local signing keychain',
  );

  for (const line of listing.split('\n')) {
    const match = IDENTITY_LINE.exec(line);

    if (match?.[2] === LOCAL_SIGNING_NAME) return { hash: match[1], status: match[3] };
  }

  return undefined;
};

export const LOCAL_SIGNING_FIX = `Run \`${LOCAL_SIGNING_COMMAND} remove\` to go back to ad hoc signing, then \`${LOCAL_SIGNING_COMMAND}\` to make a new identity; macOS asks for Visor's permissions once more after either.`;

/**
 * The identity an install signs with, unlocked and ready, or `undefined` when there is none. A
 * broken one throws: signing ad hoc instead would quietly reset every permission.
 */
export const unlockLocalIdentity = async (
  home: string,
  run: CommandRun,
): Promise<SigningIdentity | undefined> => {
  const { folder, keychain, password: passwordFile } = localSigningPaths(home);

  if (!(await exists(folder))) return undefined;

  const fail = (cause: string) =>
    new Error(`The local signing identity can't sign this build: ${cause} ${LOCAL_SIGNING_FIX}`);

  if (!(await exists(keychain))) throw fail(`its keychain is missing from ${folder}.`);

  let password: string;

  try {
    password = (await readFile(passwordFile, 'utf8')).trim();
  } catch (error) {
    if (isMissing(error)) throw fail(`its password file is missing from ${folder}.`);

    throw error;
  }

  try {
    await check(run, [SECURITY, 'unlock-keychain', '-p', password, keychain], 'Unlocking');
  } catch (error) {
    throw fail(`its keychain won't unlock (${error instanceof Error ? error.message : error}).`);
  }

  const identity = await findIdentity(run, keychain);

  if (!identity) throw fail('its keychain holds no code-signing identity.');

  if (/EXPIRED/.test(identity.status)) throw fail('its certificate has expired.');

  return { hash: identity.hash, keychain };
};

/** The certificate's subject, SHA-1 fingerprint (the hash codesign records) and expiry. */
export const describeLocalIdentity = async (home: string, run: CommandRun) => {
  const { folder, keychain } = localSigningPaths(home);

  if (!(await exists(keychain))) return undefined;

  const pem = await check(
    run,
    [SECURITY, 'find-certificate', '-c', LOCAL_SIGNING_NAME, '-p', keychain],
    'Reading the certificate',
  );

  const details = await check(
    run,
    [OPENSSL, 'x509', '-noout', '-subject', '-fingerprint', '-sha1', '-enddate'],
    'Describing the certificate',
    pem,
  );

  return { folder, keychain, details: details.trim() };
};

/** What the checkout install signs with, saying which, and how to keep permissions without one. */
export const installSigningIdentity = async (
  home: string,
  run: CommandRun,
  log: (message: string) => void,
) => {
  const identity = await unlockLocalIdentity(home, run);

  log(
    identity
      ? `Signing with ${LOCAL_SIGNING_NAME} (${identity.hash}), so macOS keeps Visor's permissions.`
      : `Signing ad hoc, so macOS will ask for Visor's permissions again after this build. \`${LOCAL_SIGNING_COMMAND}\` sets up an identity that keeps them.`,
  );

  return identity;
};

const describe = async (home: string, run: CommandRun) => {
  const identity = await describeLocalIdentity(home, run);

  return identity && `${identity.details}\nKeychain: ${identity.keychain}`;
};

/** The `desktop:signing` command: no argument makes the identity, `show` and `remove` as named. */
export const runLocalSigning = async (args: string[], home: string, run = runCommand(home)) => {
  const [action, ...rest] = args;

  if (rest.length || (action !== undefined && action !== 'show' && action !== 'remove'))
    throw new Error(`Usage: ${LOCAL_SIGNING_COMMAND} [show | remove]`);

  if (action === 'show')
    return (
      (await describe(home, run)) ??
      `No local signing identity on this Mac. \`${LOCAL_SIGNING_COMMAND}\` makes one.`
    );

  if (action === 'remove')
    return (await removeLocalIdentity(home, run))
      ? `Removed ${LOCAL_SIGNING_NAME}. Later installs are signed ad hoc, so macOS asks for Visor's permissions again after each build.`
      : 'No local signing identity to remove.';

  if (!(await createLocalIdentity(home, run)))
    return `${LOCAL_SIGNING_NAME} already exists on this Mac. \`${LOCAL_SIGNING_COMMAND} show\` describes it.`;

  return `Created ${LOCAL_SIGNING_NAME}.\n${await describe(home, run)}\nIts keychain isn't on your keychain search list; installs hand it to codesign by path. The next \`bun run desktop:install\` signs with it: macOS asks for Visor's permissions once more, then keeps them for later builds on this Mac.`;
};

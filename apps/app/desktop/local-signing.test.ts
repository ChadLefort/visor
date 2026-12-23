import { afterEach, expect, test } from 'bun:test';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installSigningIdentity, runLocalSigning } from './local-signing';

type CommandRun = NonNullable<Parameters<typeof runLocalSigning>[2]>;

const HASH = 'F7758154FA66B9D6161CF4E5BA40D7D4EFEB32C2';
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

// oxlint-disable-next-line visor/comments -- the path the published docs give
// Where the docs tell the owner the identity lives.
const localSigningPaths = (home: string) => {
  const folder = join(home, 'Library/Application Support/Visor Local Signing');

  return {
    folder,
    keychain: join(folder, 'signing.keychain-db'),
    password: join(folder, 'keychain-password'),
  };
};

const temporaryHome = async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-local-signing-'));

  directories.push(home);

  return home;
};

const stub = (
  options: { fail?: string; identities?: string } = {},
): { run: CommandRun; calls: string[][] } => {
  const calls: string[][] = [];

  const identities =
    options.identities ??
    `\nPolicy: Code Signing\n  Matching identities\n  1) ${HASH} "Visor Local Signing" (CSSMERR_TP_NOT_TRUSTED)\n     1 identities found\n`;

  const run: CommandRun = async (command) => {
    calls.push(command);

    const [, subcommand] = command;

    if (subcommand === options.fail) return { code: 1, stdout: '', stderr: `${subcommand} broke` };

    if (subcommand === 'create-keychain') await writeFile(command.at(-1) ?? '', 'keychain');

    const stdout =
      subcommand === 'find-identity'
        ? identities
        : subcommand === 'x509'
          ? `subject= /CN=Visor Local Signing\nSHA1 Fingerprint=F7:75\nnotAfter=Nov  9 2036 GMT\n`
          : '';

    return { code: 0, stdout, stderr: '' };
  };

  return { run, calls };
};

const commands = (calls: string[][]) => calls.map((command) => command.slice(0, 2).join(' '));

test('setup makes the certificate and a keychain of its own, then is a no-op', async () => {
  const home = await temporaryHome();
  const { run, calls } = stub();
  const paths = localSigningPaths(home);

  const created = await runLocalSigning([], home, run);

  expect(commands(calls)).toEqual([
    '/usr/bin/openssl req',
    '/usr/bin/openssl pkcs12',
    '/usr/bin/security create-keychain',
    '/usr/bin/security set-keychain-settings',
    '/usr/bin/security unlock-keychain',
    '/usr/bin/security import',
    '/usr/bin/security find-certificate',
    '/usr/bin/openssl x509',
  ]);

  const password = await readFile(paths.password, 'utf8');
  const [req, pkcs12, create, settings, , importing] = calls;

  expect(password).toMatch(/^[0-9a-f]{48}$/);
  expect((await lstat(paths.password)).mode & 0o777).toBe(0o600);
  expect((await lstat(paths.folder)).mode & 0o777).toBe(0o700);
  expect(req).toEqual(expect.arrayContaining(['-x509', '-nodes', '-days', '3650']));
  expect(pkcs12).toEqual(expect.arrayContaining(['-passout', `file:${paths.password}`]));
  expect(create).toEqual(['/usr/bin/security', 'create-keychain', '-p', password, paths.keychain]);
  expect(settings).toEqual(['/usr/bin/security', 'set-keychain-settings', paths.keychain]);
  expect(importing).toEqual(
    expect.arrayContaining(['-k', paths.keychain, '-T', '/usr/bin/codesign']),
  );
  expect(calls.flat()).not.toContain('list-keychains');
  expect(calls.flat()).not.toContain('default-keychain');
  expect(created).toContain('Created Visor Local Signing');
  expect(created).not.toContain(password);

  const key = req[req.indexOf('-keyout') + 1];

  expect(key.startsWith(paths.folder)).toBe(false);
  await expect(lstat(key)).rejects.toThrow();

  calls.length = 0;

  expect(await runLocalSigning([], home, run)).toContain('already exists');
  expect(calls).toEqual([]);
});

test('a failed setup leaves no half-made identity', async () => {
  const home = await temporaryHome();
  const { run, calls } = stub({ fail: 'import' });

  await expect(runLocalSigning([], home, run)).rejects.toThrow('Importing the identity failed');
  expect(commands(calls).at(-1)).toBe('/usr/bin/security delete-keychain');
  await expect(lstat(localSigningPaths(home).folder)).rejects.toThrow();
});

test('show and remove', async () => {
  const home = await temporaryHome();
  const { run, calls } = stub();

  expect(await runLocalSigning(['show'], home, run)).toContain('No local signing identity');
  expect(await runLocalSigning(['remove'], home, run)).toContain('No local signing identity');

  await runLocalSigning([], home, run);

  expect(await runLocalSigning(['show'], home, run)).toContain('notAfter=Nov  9 2036');

  calls.length = 0;

  expect(await runLocalSigning(['remove'], home, run)).toContain('Removed Visor Local Signing');
  expect(calls).toEqual([
    ['/usr/bin/security', 'delete-keychain', localSigningPaths(home).keychain],
  ]);
  await expect(lstat(localSigningPaths(home).folder)).rejects.toThrow();
  await expect(runLocalSigning(['make'], home, run)).rejects.toThrow('Usage');
});

test('an install without an identity signs ad hoc and says how to keep permissions', async () => {
  const home = await temporaryHome();
  const { run, calls } = stub();
  const log: string[] = [];

  expect(await installSigningIdentity(home, (line) => log.push(line), run)).toBeUndefined();
  expect(calls).toEqual([]);
  expect(log).toEqual([
    "Signing ad hoc, so macOS will ask for Visor's permissions again after this build. `bun run desktop:signing` sets up an identity that keeps them.",
  ]);
});

test('an install unlocks the identity and signs with it', async () => {
  const home = await temporaryHome();
  const { run, calls } = stub();
  const log: string[] = [];
  const { keychain, password } = localSigningPaths(home);

  await runLocalSigning([], home, run);
  calls.length = 0;

  expect(await installSigningIdentity(home, (line) => log.push(line), run)).toEqual({
    hash: HASH,
    keychain,
  });
  expect(calls).toEqual([
    ['/usr/bin/security', 'unlock-keychain', '-p', await readFile(password, 'utf8'), keychain],
    ['/usr/bin/security', 'find-identity', '-p', 'codesigning', keychain],
  ]);
  expect(log).toEqual([
    `Signing with Visor Local Signing (${HASH}), so macOS keeps Visor's permissions.`,
  ]);
});

test.each([
  ['a locked keychain', { fail: 'unlock-keychain' }, "won't unlock"],
  ['no identity', { identities: '  0 identities found\n' }, 'no code-signing identity'],
  [
    'an expired certificate',
    { identities: `  1) ${HASH} "Visor Local Signing" (CSSMERR_TP_CERT_EXPIRED)\n` },
    'has expired',
  ],
])('an identity with %s stops the install', async (_name, options, cause) => {
  const home = await temporaryHome();

  await runLocalSigning([], home, stub().run);

  const failing = installSigningIdentity(home, () => undefined, stub(options).run);

  await expect(failing).rejects.toThrow(cause);
  await expect(failing).rejects.toThrow('bun run desktop:signing remove');
  await expect(failing).rejects.not.toThrow(
    await readFile(localSigningPaths(home).password, 'utf8'),
  );
});

test('a missing password file stops the install', async () => {
  const home = await temporaryHome();

  await runLocalSigning([], home, stub().run);
  await rm(localSigningPaths(home).password);

  await expect(installSigningIdentity(home, () => undefined, stub().run)).rejects.toThrow(
    'password file is missing',
  );
});

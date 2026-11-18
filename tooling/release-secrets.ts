// Sets the Release workflow's secrets on GitHub, from a Developer ID .p12 and the frame's keystore.
// Either half can be skipped, and running it again replaces what it sets. On a Mac:
//
//   bun run release:secrets
//
// The .p12 goes into a throwaway keychain, as the workflow imports it, and must hold exactly one
// Developer ID Application identity; the identity and team ID come from it. Apple checks the Apple
// ID and app-specific password as they're saved in the visor-notary keychain profile, which
// `APPLE_NOTARY_PROFILE=visor-notary bun run desktop:release` signs and notarizes with on this Mac.
// The frame's keystore must be the one the installed frame app is signed with: Android refuses an
// update signed with another key.
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { passwordPrompt } from '../apps/app/src/server/auth/passwords/password-prompt';
import { GITHUB } from '../apps/site/src/links';

/** Every secret the Release workflow reads, by what it signs. */
export const RELEASE_SECRETS = {
  developerId: [
    'MACOS_CERTIFICATE',
    'MACOS_CERTIFICATE_PASSWORD',
    'MACOS_SIGN_IDENTITY',
    'APPLE_ID',
    'APPLE_APP_PASSWORD',
    'APPLE_TEAM_ID',
  ],
  frame: [
    'VISOR_FRAME_KEYSTORE_BASE64',
    'VISOR_FRAME_KEYSTORE_PASS',
    'VISOR_FRAME_KEY_ALIAS',
    'VISOR_FRAME_KEY_PASS',
  ],
} as const;

// Without these the workflow stops: all six Apple ones or none, and the frame's keystore always.
const REQUIRED = [
  ...RELEASE_SECRETS.developerId,
  'VISOR_FRAME_KEYSTORE_BASE64',
  'VISOR_FRAME_KEYSTORE_PASS',
];

const REPOSITORY = new URL(GITHUB).pathname.slice(1);
const NOTARY_PROFILE = 'visor-notary';
const DEVELOPER_ID = /^Developer ID Application: .+ \(([A-Z0-9]{10})\)$/;

/** The one Developer ID Application identity in `security find-identity` output, and its team. */
export const developerIdentity = (output: string) => {
  const names = [...new Set([...output.matchAll(/"([^"]+)"/g)].map((match) => match[1]))];
  const [identity, ...others] = names;
  const team = identity && others.length === 0 ? DEVELOPER_ID.exec(identity)?.[1] : undefined;

  if (!identity || !team)
    throw new Error(
      `The .p12 must hold exactly one Developer ID Application identity. It holds: ${names.join(', ') || 'none'}.`,
    );

  return { identity, team };
};

// The command's output. A failure names only the command, never its arguments, which hold secrets.
const run = (command: string[], input?: string) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, {
    stdin: input === undefined ? 'ignore' : Buffer.from(input),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (exitCode !== 0)
    throw new Error(`${command.slice(0, 2).join(' ')} failed: ${stderr.toString().trim()}`);

  return stdout.toString();
};

const ask = async (label: string) => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });

  try {
    return (await terminal.question(label)).trim();
  } finally {
    terminal.close();
  }
};

const askFile = async (label: string) => {
  const path = await ask(label);

  if (!path) return undefined;

  const file = resolve(path.replace(/^~(?=$|\/)/, homedir()));

  if (!(await Bun.file(file).exists())) throw new Error(`No file at ${file}.`);

  return file;
};

const base64 = async (file: string) =>
  Buffer.from(await Bun.file(file).arrayBuffer()).toString('base64');

const setSecret = (name: string, value: string) => {
  run(['gh', 'secret', 'set', name, '--repo', REPOSITORY], value);
  console.log(`Set ${name}.`);
};

// The .p12's identity, from a keychain that exists only while this looks.
const p12Identity = async (p12: string, password: string) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-p12-'));
  const keychain = join(folder, 'check.keychain-db');
  const keychainPassword = crypto.randomUUID();

  try {
    run(['/usr/bin/security', 'create-keychain', '-p', keychainPassword, keychain]);
    run(['/usr/bin/security', 'unlock-keychain', '-p', keychainPassword, keychain]);
    run([
      '/usr/bin/security',
      'import',
      p12,
      '-k',
      keychain,
      '-P',
      password,
      '-T',
      '/usr/bin/codesign',
    ]);

    return developerIdentity(
      run(['/usr/bin/security', 'find-identity', '-p', 'codesigning', keychain]),
    );
  } finally {
    Bun.spawnSync(['/usr/bin/security', 'delete-keychain', keychain]);
    await rm(folder, { recursive: true, force: true });
  }
};

const setDeveloperId = async () => {
  const p12 = await askFile('Developer ID .p12 (Enter to skip): ');

  if (!p12) return;

  const p12Password = await passwordPrompt("The .p12's password: ");
  const { identity, team } = await p12Identity(p12, p12Password);

  console.log(`${identity}, team ${team}.`);

  const appleId = await ask('Apple ID: ');
  const appPassword = await passwordPrompt('App-specific password: ');

  // Apple checks the account here, before any secret changes.
  run([
    '/usr/bin/xcrun',
    'notarytool',
    'store-credentials',
    NOTARY_PROFILE,
    '--apple-id',
    appleId,
    '--team-id',
    team,
    '--password',
    appPassword,
  ]);
  console.log(`Saved the ${NOTARY_PROFILE} notary profile.`);

  setSecret('MACOS_CERTIFICATE', await base64(p12));
  setSecret('MACOS_CERTIFICATE_PASSWORD', p12Password);
  setSecret('MACOS_SIGN_IDENTITY', identity);
  setSecret('APPLE_ID', appleId);
  setSecret('APPLE_APP_PASSWORD', appPassword);
  setSecret('APPLE_TEAM_ID', team);
};

const setFrameKeystore = async () => {
  const keystore = await askFile("The frame's keystore (Enter to skip): ");

  if (!keystore) return;

  const password = await passwordPrompt("The keystore's password: ");
  const alias = await ask("The key's alias (Enter for frame): ");
  const keyPassword = await passwordPrompt("The key's password (Enter for the keystore's): ");

  setSecret('VISOR_FRAME_KEYSTORE_BASE64', await base64(keystore));
  setSecret('VISOR_FRAME_KEYSTORE_PASS', password);

  if (alias) setSecret('VISOR_FRAME_KEY_ALIAS', alias);

  if (keyPassword) setSecret('VISOR_FRAME_KEY_PASS', keyPassword);
};

if (import.meta.main) {
  if (process.platform !== 'darwin') throw new Error('Setting the release secrets needs a Mac.');

  console.log(`Release secrets for ${REPOSITORY}.`);
  await setDeveloperId();
  await setFrameKeystore();

  const set = new Set(
    run(['gh', 'secret', 'list', '--repo', REPOSITORY])
      .split('\n')
      .map((line) => line.split('\t')[0]),
  );

  const missing = REQUIRED.filter((name) => !set.has(name));

  console.log(
    missing.length === 0
      ? 'Every secret a release needs is set.'
      : `A release still needs: ${missing.join(', ')}.`,
  );
}

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { DMG_WINDOW } from '@visor/brand/templates/dmg-background';

import { capture } from '../src/lib/processes/capture';
import { identityArguments } from './codesign';
import type { SigningIdentity } from './codesign';
import { SYSTEM_PATH } from './identity';
import { LOCAL_SIGNING_NAME } from './local-signing';
import { notaryCredentials } from './notary-credentials';
import { signMacRelease, timestampArgument } from './release-signing';

export const runCommand = async (command: string[], cwd?: string) => {
  const child = Bun.spawn(command, { cwd, stdout: 'inherit', stderr: 'inherit' });

  if ((await child.exited) !== 0) throw new Error(`${command[0]} failed.`);
};

// oxlint-disable-next-line visor/comments -- tiffutil pairs the 1x and 2x PNGs, which brand:build draws in Chromium to set the lockup's words in JetBrains Mono
const dmgBackground = async (directory: string) => {
  const tiff = join(directory, 'background.tiff');

  await runCommand([
    '/usr/bin/tiffutil',
    '-cathidpicheck',
    join(import.meta.dir, 'dmg-background.png'),
    join(import.meta.dir, 'dmg-background@2x.png'),
    '-out',
    tiff,
  ]);

  return tiff;
};

export type NotarizeOptions = {
  profile?: string;
  run?: (command: string[]) => Promise<void>;
  retryMs?: number;
};

const TRIES = 3;

// oxlint-disable-next-line visor/comments -- notarytool, stapler and codesign each quit when they lose Apple, and all can run again
const askApple = async (
  command: string[],
  { run = runCommand, retryMs = 30_000 }: NotarizeOptions,
) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await run(command);

      return;
    } catch (error) {
      if (attempt === TRIES) throw error;
    }

    console.log(`Asking Apple again in ${retryMs / 1000} seconds...`);
    await Bun.sleep(retryMs);
  }
};

const submit = (file: string, credentials: string[], options: NotarizeOptions) =>
  askApple(['/usr/bin/xcrun', 'notarytool', 'submit', file, ...credentials, '--wait'], options);

const staple = (path: string, options: NotarizeOptions) =>
  askApple(['/usr/bin/xcrun', 'stapler', 'staple', path], options);

const submitZipped = async (path: string, credentials: string[], options: NotarizeOptions) => {
  const { run = runCommand } = options;
  const scratch = await mkdtemp(join(tmpdir(), 'visor-notarize-'));
  const zip = join(scratch, `${basename(path, '.app')}.zip`);

  try {
    await run(['/usr/bin/ditto', '-c', '-k', '--keepParent', path, zip]);
    await submit(zip, credentials, options);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};

// oxlint-disable-next-line visor/comments -- a ticket can't be stapled to a folder or a bare program, so macOS asks Apple for it
export const notarizeFolder = async (
  folder: string,
  program: string,
  options: NotarizeOptions = {},
) => {
  await submitZipped(folder, notaryCredentials(options.profile), options);
  await askApple(
    ['/usr/bin/codesign', '--verify', '--strict', '-R=notarized', '--check-notarization', program],
    options,
  );
};

export const notarizeAndStaple = async (path: string, options: NotarizeOptions = {}) => {
  const credentials = notaryCredentials(options.profile);

  if (path.endsWith('.app')) {
    // oxlint-disable-next-line visor/comments -- stapler staples an app, not a zip, so the app is notarized as a zip and stapled before it goes in the DMG
    await submitZipped(path, credentials, options);
    await staple(path, options);

    return;
  }

  await submit(path, credentials, options);
  await staple(path, options);
};

export type SpctlAssessment = {
  accepted: boolean;
  output: string;
};

export type VerifyMacReleaseResult = {
  app: SpctlAssessment;
  dmg?: SpctlAssessment;
};

const assessSpctl = async (args: string[]): Promise<SpctlAssessment> => {
  const { code, stdout, stderr } = await capture(['/usr/sbin/spctl', ...args], {
    env: { PATH: SYSTEM_PATH },
  });

  const output = `${stdout}${stderr}`.trim();

  return { accepted: code === 0, output };
};

export const verifyMacRelease = async (
  paths: { app?: string; dmg?: string },
  {
    signed,
    notarized,
    run = runCommand,
    assess = assessSpctl,
  }: {
    signed: boolean;
    notarized: boolean;
    run?: (command: string[]) => Promise<void>;
    assess?: (args: string[]) => Promise<SpctlAssessment>;
  },
): Promise<VerifyMacReleaseResult> => {
  const result: VerifyMacReleaseResult = { app: { accepted: false, output: '' } };

  if (paths.app) {
    await run(['/usr/bin/codesign', '--verify', '--deep', '--strict', '--verbose=2', paths.app]);

    if (notarized) await run(['/usr/bin/xcrun', 'stapler', 'validate', paths.app]);

    result.app = await assess(['--assess', '--type', 'execute', '-vv', paths.app]);

    if (notarized && !result.app.accepted) {
      throw new Error(`spctl rejected ${paths.app}: ${result.app.output}`);
    }
  }

  if (paths.dmg) {
    if (signed) {
      await run(['/usr/bin/codesign', '--verify', '--strict', '--verbose=2', paths.dmg]);
    }

    if (notarized) await run(['/usr/bin/xcrun', 'stapler', 'validate', paths.dmg]);

    result.dmg = await assess([
      '--assess',
      '--type',
      'open',
      '--context',
      'context:primary-signature',
      '-vv',
      paths.dmg,
    ]);

    if (notarized && !result.dmg.accepted) {
      throw new Error(`spctl rejected ${paths.dmg}: ${result.dmg.output}`);
    }
  }

  return result;
};

type MacRelease = {
  title: string;
  dmg: string;
  contents: string;
  identity?: string | SigningIdentity;
  timestamp: boolean;
  notarize: boolean;
  notaryProfile?: string;
} & Pick<Parameters<typeof signMacRelease>[1], 'entitlements' | 'host'>;

const signAndNotarize = async (app: string, release: MacRelease) => {
  const { identity, entitlements, host, timestamp, notarize, notaryProfile } = release;

  const signer = typeof identity === 'string' ? identity : LOCAL_SIGNING_NAME;

  console.log(identity ? `Signing as ${signer}...` : 'Signing ad hoc (no VISOR_SIGN_IDENTITY)...');

  await signMacRelease(app, { identity, entitlements, host, timestamp, run: runCommand });

  if (notarize) await notarizeAndStaple(app, { profile: notaryProfile });
};

export const packageMacRelease = async (app: string, release: MacRelease) => {
  const dmgbuild = Bun.which('uvx');

  if (!dmgbuild) throw new Error('Building the DMG needs uv: brew install uv.');

  const { title, dmg, contents, identity, timestamp, notarize, notaryProfile } = release;

  if (notarize && !identity) {
    throw new Error('Notarizing requires a signing identity.');
  }

  await signAndNotarize(app, release);

  // oxlint-disable-next-line visor/comments -- dmgbuild writes the window's layout without Finder, so this works without a GUI session, over SSH or in CI
  await runCommand([
    dmgbuild,
    '--from',
    'dmgbuild==1.6.5',
    // uvx takes the newest of what dmgbuild itself needs unless they are named.
    '--with',
    'ds_store==1.3.4',
    '--with',
    'mac_alias==2.2.4',
    'dmgbuild',
    '-s',
    join(import.meta.dir, 'dmg-settings.py'),
    '-D',
    `app=${app}`,
    '-D',
    `background=${await dmgBackground(contents)}`,
    '-D',
    `window=${JSON.stringify(DMG_WINDOW)}`,
    title,
    dmg,
  ]);

  if (identity) {
    await runCommand([
      '/usr/bin/codesign',
      timestampArgument(timestamp),
      ...identityArguments(identity),
      dmg,
    ]);
  }

  if (notarize) await notarizeAndStaple(dmg, { profile: notaryProfile });
};

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { DMG_WINDOW } from '@visor/brand/templates/dmg-background';

import { capture } from '../src/lib/processes/capture';
import { SYSTEM_PATH } from './identity';
import { signMacRelease } from './release-signing';

export const runCommand = async (command: string[], cwd?: string) => {
  const child = Bun.spawn(command, { cwd, stdout: 'inherit', stderr: 'inherit' });

  if ((await child.exited) !== 0) throw new Error(`${command[0]} failed.`);
};

// oxlint-disable-next-line visor/comments -- tiffutil's HiDPI check pairs the 1x and 2x images
// The DMG window's background at 1x and 2x in one TIFF, so it's sharp on any display. brand:build
// draws both PNGs in Chromium, which sets the lockup's words in JetBrains Mono.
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

export const notaryCredentials = (profile?: string, env: NodeJS.ProcessEnv = process.env) => {
  const keychainProfile = profile ?? env.APPLE_NOTARY_PROFILE;
  const { APPLE_ID, APPLE_APP_PASSWORD, APPLE_TEAM_ID } = env;

  if (keychainProfile) return ['--keychain-profile', keychainProfile];

  if (APPLE_ID && APPLE_APP_PASSWORD && APPLE_TEAM_ID) {
    return ['--apple-id', APPLE_ID, '--password', APPLE_APP_PASSWORD, '--team-id', APPLE_TEAM_ID];
  }

  throw new Error(
    'Notarizing needs --notary-profile / APPLE_NOTARY_PROFILE, or APPLE_ID, APPLE_APP_PASSWORD and APPLE_TEAM_ID.',
  );
};

export type NotarizeOptions = {
  profile?: string;
  run?: (command: string[]) => Promise<void>;
};

export const notarizeAndStaple = async (
  path: string,
  { profile, run = runCommand }: NotarizeOptions = {},
) => {
  const credentials = notaryCredentials(profile);

  if (path.endsWith('.app')) {
    // oxlint-disable-next-line visor/comments -- stapler staples an app, not a zip
    // Notarizing a zip of the app lets its ticket be stapled before it goes in the DMG.
    const scratch = await mkdtemp(join(tmpdir(), 'visor-notarize-'));
    const zip = join(scratch, `${basename(path, '.app')}.zip`);

    try {
      await run(['/usr/bin/ditto', '-c', '-k', '--keepParent', path, zip]);
      await run(['/usr/bin/xcrun', 'notarytool', 'submit', zip, ...credentials, '--wait']);
      await run(['/usr/bin/xcrun', 'stapler', 'staple', path]);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }

    return;
  }

  await run(['/usr/bin/xcrun', 'notarytool', 'submit', path, ...credentials, '--wait']);
  await run(['/usr/bin/xcrun', 'stapler', 'staple', path]);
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
  version: string;
  output: string;
  contents: string;
  identity?: string;
  notarize?: boolean;
  notaryProfile?: string;
} & Pick<Parameters<typeof signMacRelease>[1], 'entitlements' | 'host'>;

const signAndNotarize = async (app: string, release: MacRelease, shouldNotarize: boolean) => {
  const { identity, entitlements, host, notaryProfile } = release;

  console.log(
    identity ? `Signing as ${identity}...` : 'Signing ad hoc (no VISOR_SIGN_IDENTITY)...',
  );

  await signMacRelease(app, { identity, entitlements, host, run: runCommand });

  if (shouldNotarize) await notarizeAndStaple(app, { profile: notaryProfile });
};

export const packageMacRelease = async (app: string, release: MacRelease) => {
  const dmgbuild = Bun.which('uvx');

  if (!dmgbuild) throw new Error('Building the DMG needs uv: brew install uv.');

  const { title, version, output, contents, identity, notaryProfile } = release;
  const shouldNotarize = release.notarize ?? Boolean(identity);

  if (shouldNotarize && !identity) {
    throw new Error('Notarizing requires a signing identity.');
  }

  await signAndNotarize(app, release, shouldNotarize);

  const dmg = join(output, `${title.replaceAll(' ', '-')}-${version}.dmg`);

  // oxlint-disable-next-line visor/comments -- dmgbuild writes .DS_Store without Finder
  // Finder's window for the DMG: the app and Applications on the background's tiles. dmgbuild writes
  // the layout itself, so this works without a GUI session, over SSH or in CI.
  await runCommand([
    dmgbuild,
    '--from',
    'dmgbuild==1.6.5',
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

  if (identity) await runCommand(['/usr/bin/codesign', '--timestamp', '--sign', identity, dmg]);

  if (shouldNotarize) await notarizeAndStaple(dmg, { profile: notaryProfile });

  return dmg;
};

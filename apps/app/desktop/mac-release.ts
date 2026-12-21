import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { DMG_WINDOW } from '@visor/brand/templates/dmg-background';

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

const notaryCredentials = () => {
  const { APPLE_NOTARY_PROFILE, APPLE_ID, APPLE_APP_PASSWORD, APPLE_TEAM_ID } = process.env;

  if (APPLE_NOTARY_PROFILE) return ['--keychain-profile', APPLE_NOTARY_PROFILE];

  if (APPLE_ID && APPLE_APP_PASSWORD && APPLE_TEAM_ID) {
    return ['--apple-id', APPLE_ID, '--password', APPLE_APP_PASSWORD, '--team-id', APPLE_TEAM_ID];
  }

  throw new Error(
    'Notarizing needs APPLE_NOTARY_PROFILE, or APPLE_ID, APPLE_APP_PASSWORD and APPLE_TEAM_ID.',
  );
};

type MacRelease = {
  title: string;
  version: string;
  output: string;
  contents: string;
  identity?: string;
} & Pick<Parameters<typeof signMacRelease>[1], 'entitlements' | 'host'>;

const notarize = async (path: string, identity?: string) => {
  if (!identity) return;

  await runCommand([
    '/usr/bin/xcrun',
    'notarytool',
    'submit',
    path,
    ...notaryCredentials(),
    '--wait',
  ]);
};

const staple = (path: string, identity?: string) =>
  identity ? runCommand(['/usr/bin/xcrun', 'stapler', 'staple', path]) : undefined;

const signAndNotarize = async (app: string, release: MacRelease) => {
  const { identity, entitlements, host, output } = release;

  console.log(identity ? `Signing as ${identity}…` : 'Signing ad hoc (no VISOR_SIGN_IDENTITY)…');

  await signMacRelease(app, { identity, entitlements, host, run: runCommand });

  // oxlint-disable-next-line visor/comments -- stapler staples an app, not a zip
  // Notarizing a zip of the app lets its ticket be stapled before it goes in the DMG.
  const zip = join(output, `${basename(app, '.app')}.zip`);

  await runCommand(['/usr/bin/ditto', '-c', '-k', '--keepParent', app, zip]);
  await notarize(zip, identity);
  await staple(app, identity);
  await rm(zip);
};

export const packageMacRelease = async (app: string, release: MacRelease) => {
  const dmgbuild = Bun.which('uvx');

  if (!dmgbuild) throw new Error('Building the DMG needs uv: brew install uv.');

  await signAndNotarize(app, release);

  const { title, version, output, contents, identity } = release;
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

  await notarize(dmg, identity);
  await staple(dmg, identity);

  return dmg;
};

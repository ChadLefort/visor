// oxlint-disable-next-line visor/comments
// Builds the app for release. On a Mac: in a DMG, signed ad hoc, or with a Developer ID and then
// notarized and stapled when VISOR_SIGN_IDENTITY names one. On Linux x64, in the image
// desktop/linux.Dockerfile builds: a .deb, an .rpm and an Arch package.
//
// VISOR_SIGN_IDENTITY       "Developer ID Application: Name (TEAMID)"; without it the app is signed
//                        ad hoc and nothing is notarized, which only a local build does: the
//                        Release workflow always passes one.
// APPLE_NOTARY_PROFILE   A notarytool keychain profile (`xcrun notarytool store-credentials`), for
//                        building on the owner's Mac.
// APPLE_ID, APPLE_APP_PASSWORD, APPLE_TEAM_ID
//                        Or the Apple account and app-specific password, for CI.
//
// desktop/release.json lists the skills the app carries, from the repository's desktop/skills. The
// app only carries them: setup installs them into the user's own directory.
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import {
  APP_NAME,
  bundleLayout,
  DESKTOP_RUNTIME,
  desktopPlatform,
} from '@visor/shared/build/desktop-runtime';
import * as z from 'zod/mini';

import { bundleAppManifest } from './app-manifest';
import { stageDesktop } from './build-artifact';
import { createLinuxIcon } from './icon';
import { buildLinuxPackages } from './linux-packages';
import { signMacRelease } from './release-signing';
import { bundleSkills, REPOSITORY_SKILLS, skillSources } from './release-skills';
import { sha256 } from './runtime-integrity';
import { RELEASE } from './stage-layout';
import { stageRelease } from './stage-manifest';

const project = resolve(import.meta.dir, '..');
const output = join(project, RELEASE);
const entitlements = join(project, 'desktop/entitlements.plist');

const pkg = z
  .object({ version: z.string() })
  .safeParse(await Bun.file(join(project, 'package.json')).json());

if (!pkg.success) {
  throw new Error("The app's package.json has no version.");
}

const { version } = pkg.data;

const identity = process.env.VISOR_SIGN_IDENTITY;
const platform = desktopPlatform();
const layout = bundleLayout(platform);

const appFiles = (app: string, ...path: string[]) => join(app, layout.app, ...path);

const release = stageRelease();

const skills = skillSources(release.skills, REPOSITORY_SKILLS);

const run = async (command: string[], cwd?: string) => {
  const child = Bun.spawn(command, { cwd, stdout: 'inherit', stderr: 'inherit' });

  if ((await child.exited) !== 0) throw new Error(`${command[0]} failed.`);
};

// The DMG window's background at 1x and 2x in one TIFF, so it's sharp on any display. brand:build
// draws both PNGs in Chromium, which sets the lockup's words in JetBrains Mono.
const dmgBackground = async (directory: string) => {
  const tiff = join(directory, 'background.tiff');

  await run([
    '/usr/bin/tiffutil',
    '-cathidpicheck',
    join(project, 'desktop/dmg-background.png'),
    join(project, 'desktop/dmg-background@2x.png'),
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

const notarize = async (path: string) => {
  if (!identity) return;

  await run(['/usr/bin/xcrun', 'notarytool', 'submit', path, ...notaryCredentials(), '--wait']);
};

const staple = (path: string) =>
  identity ? run(['/usr/bin/xcrun', 'stapler', 'staple', path]) : undefined;

const packageMac = async (app: string, contents: string) => {
  const dmgbuild = Bun.which('uvx');

  if (!dmgbuild) throw new Error('Building the DMG needs uv: brew install uv.');

  console.log(identity ? `Signing as ${identity}…` : 'Signing ad hoc (no VISOR_SIGN_IDENTITY)…');

  await signMacRelease(app, { identity, entitlements, run });

  // Notarizing a zip of the app lets its ticket be stapled before it goes in the DMG.
  const zip = join(output, `${APP_NAME}.zip`);

  await run(['/usr/bin/ditto', '-c', '-k', '--keepParent', app, zip]);
  await notarize(zip);
  await staple(app);
  await rm(zip);

  const dmg = join(output, `${release.title.replaceAll(' ', '-')}-${version}.dmg`);

  // Finder's window for the DMG: Visor and Applications on the background's tiles. dmgbuild writes the
  // layout itself, so this works without a GUI session, over SSH or in CI.
  await run([
    dmgbuild,
    '--from',
    'dmgbuild==1.6.5',
    'dmgbuild',
    '-s',
    join(project, 'desktop/dmg-settings.py'),
    '-D',
    `app=${app}`,
    '-D',
    `background=${await dmgBackground(contents)}`,
    release.title,
    dmg,
  ]);

  if (identity) await run(['/usr/bin/codesign', '--timestamp', '--sign', identity, dmg]);

  await notarize(dmg);
  await staple(dmg);

  return dmg;
};

const packageLinux = async (app: string) =>
  buildLinuxPackages({
    app,
    icon: await createLinuxIcon(project),
    title: release.title,
    version,
    destination: output,
    run: (command) => run(command),
  });

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

// The app's working copy, and on a Mac the DMG's contents with its Applications shortcut, stay out
// of the project so no watcher follows the shortcut into /Applications.
const contents = await mkdtemp(join(tmpdir(), 'visor-release-'));

console.log('Building Visor…');

const packaged = await (async () => {
  try {
    const staged = await stageDesktop();
    const app = join(contents, layout.bundle);

    try {
      await cp(staged.app, app, { recursive: true, verbatimSymlinks: true });
    } finally {
      await rm(staged.artifact, { recursive: true, force: true });
    }

    await bundleSkills(skills, appFiles(app, DESKTOP_RUNTIME.skills));
    await bundleAppManifest(appFiles(app), release.manifest);

    return platform === 'macos-arm64' ? [await packageMac(app, contents)] : await packageLinux(app);
  } finally {
    await rm(contents, { recursive: true, force: true });
  }
})();

for (const path of packaged) {
  const digest = sha256(await readFile(path));

  await writeFile(`${path}.sha256`, `${digest}  ${basename(path)}\n`);
  console.log(
    JSON.stringify({
      package: path,
      sha256: digest,
      signed: Boolean(identity),
      size: (await lstat(path)).size,
    }),
  );
}

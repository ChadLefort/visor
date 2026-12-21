import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import {
  bundleLayout,
  DESKTOP_RUNTIME,
  desktopPlatform,
} from '@visor/shared/build/desktop-runtime';
import * as z from 'zod/mini';

import { bundleAppManifest } from './app-manifest';
import { stageDesktop } from './build-artifact';
import { createLinuxIcon } from './icon';
import { buildLinuxPackages } from './linux-packages';
import { packageMacRelease, runCommand } from './mac-release';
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

const packageLinux = async (app: string) =>
  buildLinuxPackages({
    app,
    icon: await createLinuxIcon(project),
    title: release.title,
    version,
    destination: output,
    run: (command) => runCommand(command),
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

    return platform === 'macos-arm64'
      ? [
          await packageMacRelease(app, {
            title: release.title,
            version,
            output,
            contents,
            identity,
            entitlements,
          }),
        ]
      : await packageLinux(app);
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

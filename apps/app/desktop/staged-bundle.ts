import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BUNDLE_ID,
  bundleLayout,
  DESKTOP_RUNTIME,
  desktopPlatform,
} from '@visor/shared/build/desktop-runtime';

import { readInfoPlist } from './info-plist';
import { inspectResources } from './resources';
import { recordedRuntime, verifyRuntimeBytes } from './runtime-integrity';
import { readStageManifest } from './stage-manifest';

export const verifyDesktopBundle = async (app: string) => {
  const stat = await lstat(app);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('Unsafe application bundle.');
  }

  const files = await inspectResources(app);
  const platform = desktopPlatform();
  const layout = bundleLayout(platform);
  const { binaries, resources } = layout;

  if (platform === 'macos-arm64') await verifyBundleIdentifier(app);

  for (const path of [
    `${binaries}/launcher`,
    layout.bun,
    `${resources}/main.js`,
    `${layout.app}/${DESKTOP_RUNTIME.ssr}`,
  ]) {
    if (!files.some((file) => file.path === path)) {
      throw new Error(`Incomplete Visor bundle: ${path}`);
    }
  }

  for (const executable of ['launcher', 'bun']) {
    if (((await lstat(join(app, binaries, executable))).mode & 0o111) === 0) {
      throw new Error(`Non-executable Visor runtime: ${executable}`);
    }
  }

  return files;
};

// oxlint-disable-next-line visor/comments
// A Mac bundle says what it is in its Info.plist; a Linux build is only its directory.
const verifyBundleIdentifier = async (app: string) => {
  const info = await readInfoPlist(join(app, 'Contents/Info.plist'));

  if (info?.CFBundleIdentifier !== BUNDLE_ID) {
    throw new Error('Refusing an unrelated application bundle.');
  }
};

export const stagedBundle = async (artifact: string) => {
  const layout = bundleLayout(desktopPlatform());
  const app = join(artifact, layout.bundle);

  const [manifest, files] = await Promise.all([
    readStageManifest(artifact),
    verifyDesktopBundle(app),
  ]);

  if (!Bun.deepEquals(files, manifest.files)) {
    throw new Error('Staged bundle differs from its manifest.');
  }

  const runtime = await recordedRuntime(join(app, layout.resources));

  verifyRuntimeBytes(await Bun.file(join(app, layout.bun)).bytes(), runtime);

  return { app, artifact, files };
};

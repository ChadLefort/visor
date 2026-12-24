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

// oxlint-disable-next-line visor/comments -- an installed app can be any earlier build
/** Whether an app is Visor's own and safe to move. An earlier build may keep its backend elsewhere. */
export const verifyOwnBundle = async (app: string) => {
  const stat = await lstat(app);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('Unsafe application bundle.');
  }

  const platform = desktopPlatform();

  if (platform === 'macos-arm64') await verifyBundleIdentifier(app);

  const files = await inspectResources(app);
  const { binaries, bun, resources } = bundleLayout(platform);

  for (const path of [`${binaries}/launcher`, bun, `${resources}/main.js`]) {
    if (!files.some((file) => file.path === path)) {
      throw new Error(`Incomplete Visor bundle: ${path}`);
    }
  }

  return files;
};

export const verifyDesktopBundle = async (app: string) => {
  const files = await verifyOwnBundle(app);
  const layout = bundleLayout(desktopPlatform());
  const hasBackend = files.some((file) => file.path === layout.backend);
  const hasServer = files.some((file) => file.path === `${layout.app}/${DESKTOP_RUNTIME.ssr}`);

  if (!hasBackend && !hasServer) {
    throw new Error(`Incomplete Visor bundle: ${layout.backend}`);
  }

  for (const executable of ['launcher', 'bun']) {
    if (((await lstat(join(app, layout.binaries, executable))).mode & 0o111) === 0) {
      throw new Error(`Non-executable Visor runtime: ${executable}`);
    }
  }

  return files;
};

const verifyBundleIdentifier = async (app: string) => {
  const info = await readInfoPlist(join(app, 'Contents/Info.plist'));

  if (info?.CFBundleIdentifier !== BUNDLE_ID) {
    const id = info?.CFBundleIdentifier ?? 'no bundle ID';

    throw new Error(
      `desktop:install won't replace ${app}, because it's another app (${id}): move it away first.`,
    );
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

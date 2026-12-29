import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import { bundleLayout, LINUX_BUILD } from '@visor/shared/build/desktop-runtime';

import { inspectResources } from './resources';
import { recordedRuntime, verifyRuntimeBytes } from './runtime-integrity';
import { readStageManifest } from './stage-manifest';

const layout = bundleLayout('linux-x64');

const verifyDesktopBundle = async (app: string) => {
  const stat = await lstat(app);

  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('Unsafe application bundle.');
  }

  const files = await inspectResources(app);
  const launcher = `${layout.binaries}/launcher`;

  for (const path of [launcher, layout.bun, `${layout.resources}/main.js`, layout.backend]) {
    if (!files.some((file) => file.path === path)) {
      throw new Error(`Incomplete Visor bundle: ${path}`);
    }
  }

  for (const executable of [launcher, layout.bun]) {
    if (((await lstat(join(app, executable))).mode & 0o111) === 0) {
      throw new Error(`Non-executable Visor runtime: ${executable}`);
    }
  }

  return files;
};

export const stagedBundle = async (artifact: string) => {
  const app = join(artifact, LINUX_BUILD.bundle);

  const [manifest, files] = await Promise.all([
    readStageManifest(artifact),
    verifyDesktopBundle(app),
  ]);

  if (!Bun.deepEquals(files, manifest.files)) {
    throw new Error('Staged bundle differs from its manifest.');
  }

  const runtime = await recordedRuntime(join(app, layout.resources));

  verifyRuntimeBytes(await Bun.file(join(app, layout.bun)).bytes(), runtime);

  return { app, artifact };
};

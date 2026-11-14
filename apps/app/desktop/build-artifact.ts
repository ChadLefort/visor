import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { signingEnvironment } from './app-signing';
import type { SigningIdentity } from './codesign';
import { SYSTEM_PATH } from './identity';
import { stagedBundle } from './staged-bundle';

/** Builds the app; with `identity`, signed with it rather than ad hoc. */
export const stageDesktop = async (identity?: SigningIdentity) => {
  const artifact = await realpath(await mkdtemp(join(tmpdir(), 'visor-desktop-stage-')));

  try {
    const child = Bun.spawn(
      [process.execPath, '--no-env-file', join(import.meta.dir, 'stage.ts'), artifact],
      {
        env: { PATH: SYSTEM_PATH, HOME: homedir(), ...signingEnvironment(identity) },
        stdout: 'ignore',
        stderr: 'inherit',
      },
    );

    if ((await child.exited) !== 0) throw new Error('Building Visor failed.');

    return await stagedBundle(artifact);
  } catch (error) {
    await rm(artifact, { recursive: true, force: true });
    throw error;
  }
};

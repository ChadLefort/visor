import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { SYSTEM_PATH } from './identity';
import { PAYLOAD } from './stage-layout';
import { stagedBundle } from './staged-bundle';

const stage = async <T>(read: (artifact: string) => Promise<T>) => {
  const artifact = await realpath(await mkdtemp(join(tmpdir(), 'visor-desktop-stage-')));

  try {
    const child = Bun.spawn(
      [process.execPath, '--no-env-file', join(import.meta.dir, 'stage.ts'), artifact],
      {
        env: { PATH: SYSTEM_PATH, HOME: homedir() },
        stdout: 'ignore',
        stderr: 'inherit',
      },
    );

    if ((await child.exited) !== 0) throw new Error('Building Visor failed.');

    return await read(artifact);
  } catch (error) {
    await rm(artifact, { recursive: true, force: true });
    throw error;
  }
};

export const stageDesktop = () => stage(stagedBundle);

export const stagePayload = () =>
  stage(async (artifact) => ({ artifact, payload: join(artifact, PAYLOAD) }));

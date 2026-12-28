import { constants, existsSync, readFileSync, rmSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { WINDOWS_BUILDS } from '@visor/shared/build/terminal-package.node';

import type { UpdateItself } from './install';

const ANSWER_MS = 60 * 60_000;
const READ_EVERY_MS = 1000;

// oxlint-disable-next-line visor/comments -- opening a named pipe that nobody reads fails with ENXIO only when it's opened this way
const TO_A_READER = constants.O_WRONLY | constants.O_NONBLOCK;

const CLOSED = 'Open Visor on that PC, then update again.';

const ask = async (requests: string) => {
  const pipe = await open(requests, TO_A_READER).catch((error: unknown) => {
    throw new Error(CLOSED, { cause: error });
  });

  try {
    await pipe.write(`${WINDOWS_BUILDS.update}\n`);
  } finally {
    await pipe.close();
  }
};

const textOf = (path: string) =>
  Bun.file(path)
    .text()
    .catch(() => '');

// oxlint-disable-next-line visor/comments -- the Windows app closes this backend before its installer runs, and writes why that stopped before it starts it again
/** Why the update that this backend was closed for didn't happen, said once. */
export const takeFailure = (builds: string) => {
  const path = join(builds, WINDOWS_BUILDS.failure);

  if (!existsSync(path)) return undefined;

  const said = readFileSync(path, 'utf8');

  rmSync(path);

  return said;
};

export const askWindowsApp =
  (builds: string, readEveryMs = READ_EVERY_MS): UpdateItself =>
  async (_version, { report }) => {
    const requests = join(builds, WINDOWS_BUILDS.requests);
    const progress = join(builds, WINDOWS_BUILDS.progress);

    takeFailure(builds);
    await rm(progress, { force: true });
    await ask(requests);

    for (const from = performance.now(); performance.now() - from < ANSWER_MS;) {
      await Bun.sleep(readEveryMs);

      const said = takeFailure(builds);

      if (said) throw new Error(said);

      const percent = Number(await textOf(progress));

      if (percent) report('downloading', percent);

      if (!existsSync(requests)) throw new Error(CLOSED);
    }

    throw new Error('Visor on that PC didn’t finish. Open it there to see why.');
  };

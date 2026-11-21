import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Platform } from '../../apps/app/src/server/backups/folders';
import { PRACTICE_VISOR, type Profile, type Stopped } from './files';

const HOST: Platform = process.platform === 'darwin' ? 'darwin' : 'linux';

/** A folder under the system's temporary folder, removed by `using`'s end. */
export const temporaryFolder = async () => {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'visor-profile-')));

  return { path, [Symbol.asyncDispose]: () => rm(path, { recursive: true, force: true }) };
};

/** A practice profile on `home` whose clock moves a second every time it's read. */
export const pretendProfile = (home: string, overrides: Partial<Profile> = {}) => {
  let seconds = 0;
  const lines: string[] = [];

  const profile: Profile = {
    home,
    platform: HOST,
    path: '',
    practice: true,
    visor: PRACTICE_VISOR,
    now: () => new Date(2026, 10, 20, 9, 0, seconds++),
    say: (line) => lines.push(line),
    ...overrides,
  };

  return { profile, lines };
};

/** A Visor that only records being stopped and started. */
export const recordingVisor = (build?: string) => {
  const calls: string[] = [];
  const stopped: Stopped = { app: true, service: false, backend: true };

  return {
    calls,
    visor: {
      stop: async () => {
        calls.push('stop');

        return stopped;
      },
      start: async (what: Stopped) => {
        calls.push(what === stopped ? 'start' : 'start something else');
      },
      build: async () => build,
    },
  };
};

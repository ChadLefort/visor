import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Platform } from '@visor/shared/profile/profile-files.node';

import { PRACTICE_VISOR } from './files';
import type { Profile, Stopped } from './files';

const HOST: Platform = process.platform === 'darwin' ? 'darwin' : 'linux';

export const temporaryDirectory = async () => {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'visor-profile-')));

  return { path, [Symbol.asyncDispose]: () => rm(path, { recursive: true, force: true }) };
};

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

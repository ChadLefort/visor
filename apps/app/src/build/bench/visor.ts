import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { BUILD, VISOR } from './build';
import { measured, type Metric } from './metrics';

const COMMANDS = {
  '--version': { args: ['--version'], input: false },
  // The managed protocol's quickest request: a JSON list of a repository's services.
  'managed services': { args: ['managed', 'services'], input: true },
};

/**
 * visor's startup, in a throwaway HOME so it never reads the owner's state. It's not in the system
 * temp folder: run from there, visor starts about 50 ms slower on macOS.
 */
export const measureVisor = async (): Promise<Metric[]> => {
  const home = join(BUILD, 'visor-home');

  await mkdir(home, { recursive: true });

  const time = (args: string[], input: boolean) => {
    const started = performance.now();

    const { exitCode } = Bun.spawnSync([VISOR, ...args], {
      cwd: home,
      env: { HOME: home, PATH: '/usr/bin:/bin', NO_COLOR: '1' },
      stdin: input ? Buffer.from(JSON.stringify({ sourceRepo: home })) : 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
    });

    if (exitCode !== 0) throw new Error(`visor ${args.join(' ')} exited with ${exitCode}.`);

    return performance.now() - started;
  };

  try {
    return Object.entries(COMMANDS).map(([name, { args, input }]) => {
      // The first runs pay for the system checking a new binary.
      const samples = Array.from({ length: 30 }, () => time(args, input)).slice(3);

      // Other work on the machine only ever slows a start, so the fastest is the steadiest.
      return measured('visor', `visor: ${name}`, Math.min(...samples));
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
};

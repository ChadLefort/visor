import { skippedLine } from '@visor/shared/build/skipped';

import { ROOT } from '../repo';

const INSTALL = 'bun add --global fallow@3.46.0';

const CHECKS: Record<string, string[][]> = {
  'fallow:gate': [
    [process.execPath, 'run', 'health'],
    [process.execPath, 'run', 'dead-code'],
  ],
  'fallow:affected': [['fallow', 'audit', '--quiet']],
};

const run = (name: string, commands: string[][]) => {
  if (!Bun.which('fallow')) {
    const why = `Fallow isn't installed. Install it with ${INSTALL}`;

    if (!process.env.CI) {
      console.log(skippedLine(name, why));

      return 0;
    }

    console.error(why);

    return 1;
  }

  for (const command of commands) {
    const { exitCode } = Bun.spawnSync(command, {
      cwd: ROOT,
      stdio: ['ignore', 'inherit', 'inherit'],
    });

    if (exitCode !== 0) return exitCode;
  }

  return 0;
};

const [name = ''] = process.argv.slice(2);
const commands = CHECKS[name];

if (!commands) {
  throw new Error(`Usage: bun tooling/health/fallow-check.ts ${Object.keys(CHECKS).join('|')}`);
}

process.exit(run(name, commands));

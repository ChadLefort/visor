import { join, resolve } from 'node:path';

import { skippedLine } from '@visor/shared/build/skipped';

import { hutchHome } from './stage-cache';

const project = resolve(import.meta.dir, '..');

const checkPrepared = process.argv.includes('--check-if-prepared');

if (
  checkPrepared &&
  !(await Bun.file(join(project, '.hutch/devkit/api/sdks/main/index.ts')).exists())
) {
  console.log(skippedLine('desktop:typecheck', 'Electrobun SDK types are not prepared.'));
} else {
  const child = Bun.spawn(
    checkPrepared
      ? [process.execPath, '--check', '--tsconfig-override', 'desktop/tsconfig.json']
      : [join(project, '../../node_modules/.bin/electrobun'), 'prepare'],
    {
      cwd: project,
      env: { ...process.env, HUTCH_HOME: hutchHome },
      stdout: checkPrepared ? 'inherit' : 'ignore',
      stderr: 'inherit',
    },
  );

  process.exitCode = await child.exited;
}

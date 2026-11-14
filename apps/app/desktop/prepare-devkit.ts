// Projects Electrobun's SDK into .hutch/devkit, which the desktop typecheck reads. It reuses the
// stage cache, so a prepared release never downloads twice.
import { join, resolve } from 'node:path';

import { hutchHome } from './stage-cache';

const project = resolve(import.meta.dir, '..');

const checkPrepared = process.argv.includes('--check-if-prepared');

if (
  checkPrepared &&
  !(await Bun.file(join(project, '.hutch/devkit/api/sdks/main/index.ts')).exists())
) {
  console.log('desktop:typecheck skipped: Electrobun SDK types are not prepared.');
} else {
  const child = Bun.spawn(
    checkPrepared
      ? [process.execPath, '--check', '--tsconfig-override', 'desktop/tsconfig.json']
      : // Packages install at the top of the workspace, two folders above the app.
        [join(project, '../../node_modules/.bin/electrobun'), 'prepare'],
    {
      cwd: project,
      env: { ...process.env, HUTCH_HOME: hutchHome },
      stdout: checkPrepared ? 'inherit' : 'ignore',
      stderr: 'inherit',
    },
  );

  process.exitCode = await child.exited;
}

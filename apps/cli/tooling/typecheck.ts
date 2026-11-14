import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../../..');

// The CLI, its shared package and its tooling are each a TypeScript project of their own.
for (const config of [
  'apps/cli/tsconfig.json',
  'apps/cli/tooling/tsconfig.json',
  'packages/cli-shared/tsconfig.json',
]) {
  const child = Bun.spawn([process.execPath, '--check', '--tsconfig-override', config], {
    cwd: root,
    env: process.env,
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if ((await child.exited) !== 0) process.exitCode = 1;
}

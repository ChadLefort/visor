import { chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

// Builds straight into the app, so a release's visor never replaces the checkout's own.
const build = async (source: string, outfile: string, env: NodeJS.ProcessEnv) => {
  const child = Bun.spawn([process.execPath, 'apps/cli/tooling/build.ts', outfile], {
    cwd: source,
    env,
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if ((await child.exited) !== 0) throw new Error('Building the visor CLI failed.');
};

/** Builds visor into the app's `bin`. */
export const bundleManagedClis = async (
  source: string,
  output: string,
  env: NodeJS.ProcessEnv,
  compile = build,
) => {
  const bin = join(output, DESKTOP_RUNTIME.tools);
  const visor = join(bin, 'visor');

  await mkdir(bin, { recursive: true });
  await compile(source, visor, env);
  await chmod(visor, 0o755);
};

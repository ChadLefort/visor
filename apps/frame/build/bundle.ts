import { join } from 'node:path';

import { build } from 'vite';

import { measureBuild } from './measure';

/**
 * Builds the page into `outDir`, as `bun run frame:build` does. A test runner sets NODE_ENV to
 * `test`, which Vite's mode doesn't override for the React plugin: it would write development JSX
 * calls carrying each file's path on this machine, so the page would weigh more the longer the
 * checkout's path. The build runs as production whatever started it, then puts NODE_ENV back.
 */
export const buildFrame = async (outDir: string) => {
  const runner = process.env.NODE_ENV;

  process.env.NODE_ENV = 'production';

  try {
    return await build({
      root: join(import.meta.dir, '..'),
      configFile: join(import.meta.dir, '../vite.config.ts'),
      configLoader: 'native',
      mode: 'production',
      logLevel: 'warn',
      build: { outDir, emptyOutDir: true },
    });
  } finally {
    if (runner === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = runner;
  }
};

if (import.meta.main) {
  const outDir = join(import.meta.dir, '../dist');

  await buildFrame(outDir);

  const measured = await measureBuild(outDir);

  for (const { path, gzip } of measured.sized) {
    console.log(`${path}  ${(gzip / 1024).toFixed(1)} KB gzip`);
  }

  console.log(
    `Initial JS ${(measured.initialJs / 1024).toFixed(1)} KB, lazy JS ${(measured.lazyJs / 1024).toFixed(1)} KB, initial CSS ${(measured.initialCss / 1024).toFixed(1)} KB, lazy CSS ${(measured.lazyCss / 1024).toFixed(1)} KB, all gzip`,
  );
}

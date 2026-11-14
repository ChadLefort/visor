import { mkdir, rm } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

import { sentinelIconPng } from '@visor/brand/image.node';

import manifest from './manifest.json';
import extensionPackage from './package.json';

export const buildExtension = async (outdir = resolve(import.meta.dir, 'dist')) => {
  const result = await Bun.build({
    entrypoints: [
      resolve(import.meta.dir, 'src/worker.ts'),
      resolve(import.meta.dir, manifest.action.default_popup),
    ],
    target: 'browser',
    format: 'esm',
    reactCompiler: true,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    naming: { entry: '[name].[ext]', asset: '[name]-[hash].[ext]' },
    throw: false,
  });

  for (const diagnostic of result.logs) console.error(diagnostic);

  if (!result.success || result.logs.length > 0) {
    throw new Error('Extension build failed: compiler diagnostics must be fixed.');
  }

  await rm(outdir, { recursive: true, force: true });
  await mkdir(outdir, { recursive: true });

  await Promise.all([
    ...result.outputs.map((output) => Bun.write(resolve(outdir, basename(output.path)), output)),
    ...[16, 32, 48, 128].map((size) =>
      Bun.write(resolve(outdir, `icon-${size}.png`), sentinelIconPng(size)),
    ),
    ...['Roboto-OFL.txt', 'JetBrainsMono-OFL.txt'].map((name) =>
      Bun.write(
        resolve(outdir, name),
        Bun.file(resolve(import.meta.dir, '../../packages/ui/src/assets/fonts', name)),
      ),
    ),
    // The package's version is the extension's, so Chrome's copy is written with it.
    Bun.write(
      resolve(outdir, 'manifest.json'),
      `${JSON.stringify({ ...manifest, version: extensionPackage.version }, null, 2)}\n`,
    ),
  ]);
};

if (import.meta.main) await buildExtension();

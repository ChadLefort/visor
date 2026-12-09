import { mkdir, rm } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

import { mascotIconPng } from '@visor/brand/image.node';
import { PRODUCTION_DEFINE } from '@visor/shared/build/production-build';

import manifest from './manifest.json';
import extensionPackage from './package.json';
import { HOST_PERMISSIONS } from './src/origins';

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
    define: PRODUCTION_DEFINE,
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
      Bun.write(resolve(outdir, `icon-${size}.png`), mascotIconPng(size)),
    ),
    // `bun run notices` writes the licences of everything the extension carries, its fonts included.
    Bun.write(
      resolve(outdir, 'THIRD-PARTY-NOTICES.md'),
      Bun.file(resolve(import.meta.dir, 'THIRD-PARTY-NOTICES.md')),
    ),
    Bun.write(
      resolve(outdir, 'manifest.json'),
      `${JSON.stringify(
        {
          ...manifest,
          version: extensionPackage.version,
          optional_host_permissions: HOST_PERMISSIONS,
        },
        null,
        2,
      )}\n`,
    ),
  ]);
};

if (import.meta.main) await buildExtension();

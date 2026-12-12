import { join, resolve } from 'node:path';

import * as z from 'zod/mini';

import { BACKEND_ONLY_ENVIRONMENT } from '~/server/processes/environment';

import { measured } from './metrics';
import type { Metric } from './metrics';
import { pageBytes, totalOf } from './pages';
import type { Sizes } from './pages';
import { runChild } from './process';

export const root = resolve(import.meta.dir, '../../..');
/** Git-ignored, so a bench never leaves output in tracked paths or the checkout's own dist. */
export const BUILD = join(root, 'perf/build');
export const VISOR = join(BUILD, 'visor');

const run = (command: string[], env: Record<string, string | undefined> = process.env) =>
  runChild(command.join(' '), command, { cwd: root, env });

export const buildApp = async () => {
  await run([
    process.execPath,
    '--bun',
    'vite',
    'build',
    '--configLoader',
    'native',
    '--outDir',
    BUILD,
    '--manifest',
  ]);
  await run([process.execPath, join(root, 'src/build/backend-aot.ts'), BUILD]);
  await run([process.execPath, join(root, '../cli/tooling/build.ts'), VISOR], {
    ...process.env,
    ...BACKEND_ONLY_ENVIRONMENT,
  });
};

const ManifestSchema = z.record(
  z.string(),
  z.object({
    file: z.string(),
    src: z.optional(z.string()),
    name: z.optional(z.string()),
    isEntry: z.optional(z.boolean()),
    imports: z.optional(z.array(z.string())),
    css: z.optional(z.array(z.string())),
  }),
);

const TOP_CHUNKS = 10;

type Manifest = z.infer<typeof ManifestSchema>;

// Chunks by name rather than hashed file, so a rebuild keeps their rows. Rolldown names several
// shared chunks `dist`, which are numbered from the largest.
const largestChunks = (manifest: Manifest, sizes: Sizes) => {
  const names = new Map(Object.values(manifest).map(({ file, name }) => [file, name]));
  const seen = new Map<string, number>();

  return [...sizes]
    .filter(([file]) => file.endsWith('.js'))
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, TOP_CHUNKS)
    .map(([file, size]) => {
      const name = names.get(file) ?? file.replace(/^assets\/(.*)-[\w-]{8}\.js$/, '$1');
      const count = (seen.get(name) ?? 0) + 1;

      seen.set(name, count);

      return {
        ...measured('bundle', `bundle: chunk ${name}${count > 1 ? ` ${count}` : ''}`, size),
        optional: true,
      };
    });
};

export const measureBundle = async (): Promise<Metric[]> => {
  const client = join(BUILD, 'client');
  const manifest = ManifestSchema.parse(await Bun.file(join(client, '.vite/manifest.json')).json());
  const sizes: Sizes = new Map();

  for await (const file of new Bun.Glob('assets/**/*.{js,css}').scan({ cwd: client })) {
    sizes.set(file, Bun.file(join(client, file)).size);
  }

  return [
    ...pageBytes(manifest, sizes),
    ...largestChunks(manifest, sizes),
    measured('bundle', 'bundle: total js', totalOf(sizes.keys(), sizes, '.js')),
    measured('bundle', 'bundle: total css', totalOf(sizes.keys(), sizes, '.css')),
  ];
};

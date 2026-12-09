import { join, resolve } from 'node:path';

import * as z from 'zod/mini';

import { measured } from './metrics';
import type { Metric } from './metrics';
import { runChild } from './process';

export const root = resolve(import.meta.dir, '../../..');
/** Git-ignored, so a bench never leaves output in tracked paths or the checkout's own dist. */
export const BUILD = join(root, 'perf/build');
export const VISOR = join(BUILD, 'visor');

const run = (command: string[], env: Record<string, string | undefined> = process.env) =>
  runChild(command.join(' '), command, { cwd: root, env });

/**
 * The environment visor's build runs in: the bench's, without the owner's own visor. With
 * VISOR_CLI_ENTRY it would build his entry instead of this repository's, and VISOR_CLI_OUT would
 * write it elsewhere.
 */
export const cliBuildEnvironment = (env: Record<string, string | undefined>) => {
  const { VISOR_CLI_PATH: _path, VISOR_CLI_ENTRY: _entry, VISOR_CLI_OUT: _out, ...rest } = env;

  return rest;
};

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
  await run(
    [process.execPath, join(root, '../cli/tooling/build.ts'), VISOR],
    cliBuildEnvironment(process.env),
  );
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

export const PAGES = {
  '/chat': { url: '/chat', routes: ['_workspace.tsx', '_workspace.chat.index.tsx'] },
  '/development/$key': {
    url: '/development/TEST-436',
    routes: ['_workspace.tsx', '_workspace.development.$key.tsx'],
  },
  '/calendar': { url: '/calendar', routes: ['_workspace.tsx', '_workspace.calendar.tsx'] },
  // Desktop visits the index before redirecting to the first section.
  '/settings': {
    url: '/settings',
    routes: ['settings.tsx', 'settings.index.tsx', 'settings.$section.tsx'],
  },
  '/code': { url: '/code', routes: ['_workspace.tsx', '_workspace.code.tsx'] },
};

const TOP_CHUNKS = 10;

type Manifest = z.infer<typeof ManifestSchema>;

type Sizes = Map<string, number>;

type ChunkNode = { src?: string | null; isEntry?: boolean; imports?: string[] };

const isRoute = (src: string | null | undefined, routes: string[]) => {
  const path = src?.split('?')[0];

  return routes.some(
    (file) => path === `src/routes/${file}` || path?.endsWith(`/src/routes/${file}`),
  );
};

// oxlint-disable-next-line visor/comments -- Vite manifest and plugin bundle name sources differently
/**
 * The chunks a page with these route files loads first: the entries and route chunks with
 * everything they import statically. Vite's manifest names sources from the app's root, while the
 * bundle the build hands its plugins names them by absolute path.
 */
export const firstLoadChunks = <T extends ChunkNode>(
  graph: Record<string, T>,
  routes: string[],
) => {
  const seen = new Set<string>();

  const pending = Object.keys(graph).filter(
    (key) => graph[key].isEntry || isRoute(graph[key].src, routes),
  );

  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    if (seen.has(key)) continue;

    seen.add(key);
    pending.push(...(graph[key].imports ?? []).filter((file) => Object.hasOwn(graph, file)));
  }

  return [...seen].map((key) => graph[key]);
};

const totalOf = (files: Iterable<string>, sizes: Sizes, extension: string) =>
  [...files]
    .filter((file) => file.endsWith(extension))
    .reduce((sum, file) => sum + (sizes.get(file) ?? 0), 0);

export const pageBytes = (manifest: Manifest, sizes: Sizes) =>
  Object.entries(PAGES).flatMap(([page, { routes }]) => {
    const files = new Set(
      firstLoadChunks(manifest, routes).flatMap(({ file, css }) => [file, ...(css ?? [])]),
    );

    return [
      measured('bundle', `bundle: ${page} js`, totalOf(files, sizes, '.js')),
      measured('bundle', `bundle: ${page} css`, totalOf(files, sizes, '.css')),
    ];
  });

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

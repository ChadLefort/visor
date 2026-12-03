import { readdir, stat, utimes } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { resolveConfig } from 'vite';

// The typecheck needs src/routeTree.gen.ts, which Git ignores and the Vite plugin writes on a build
// or a dev server start. Resolving the app's Vite config runs that same generator, with Start's
// options, without building, so a fresh clone or worktree typechecks first thing. It's skipped
// while the file is newer than every route and the Vite config.
const app = resolve(import.meta.dir, '../..');
const routes = join(app, 'src/routes');
const tree = join(app, 'src/routeTree.gen.ts');
const viteConfig = join(app, 'vite.config.ts');

const modified = async (path: string) => (await stat(path)).mtimeMs;

// oxlint-disable-next-line visor/comments
// Directories count too: adding, removing or renaming a route changes its directory's time.
const newestSource = async () => {
  const entries = await readdir(routes, { recursive: true });

  const times = await Promise.all(
    [routes, viteConfig, ...entries.map((entry) => join(routes, entry))].map(modified),
  );

  return Math.max(...times);
};

const current = async () =>
  (await Bun.file(tree).exists()) && (await modified(tree)) > (await newestSource());

if (!(await current())) {
  await resolveConfig({ root: app, configFile: viteConfig, configLoader: 'native' }, 'build');

  if (!(await Bun.file(tree).exists())) {
    throw new Error('The route generator ran but wrote no src/routeTree.gen.ts.');
  }

  // The generator leaves an unchanged file alone, so its time is set to mark it current.
  const now = new Date();

  await utimes(tree, now, now);
}

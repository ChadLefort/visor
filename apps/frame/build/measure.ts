import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const gzipSize = async (path: string) =>
  Bun.gzipSync(new Uint8Array(await Bun.file(path).arrayBuffer()), { level: 9 }).length;

export const measureBuild = async (outDir: string) => {
  const html = await Bun.file(join(outDir, 'index.html')).text();

  const initial = [
    ...html.matchAll(/(?:src|href)="\/frame\/(assets\/[^"]+\.(?:js|css))"/g),
  ].flatMap(([, path]) => (path ? [path] : []));

  const assets = (await readdir(join(outDir, 'assets'))).map((name) => `assets/${name}`);

  const sized = await Promise.all(
    assets.map(async (path) => ({ path, gzip: await gzipSize(join(outDir, path)) })),
  );

  const sum = (paths: readonly string[]) =>
    sized.filter(({ path }) => paths.includes(path)).reduce((total, { gzip }) => total + gzip, 0);

  const scripts = assets.filter((path) => path.endsWith('.js'));
  const styles = assets.filter((path) => path.endsWith('.css'));

  const lazy = (paths: readonly string[]) => paths.filter((path) => !initial.includes(path));

  return {
    initial,
    initialJs: sum(scripts.filter((path) => initial.includes(path))),
    lazyJs: sum(lazy(scripts)),
    initialCss: sum(styles.filter((path) => initial.includes(path))),
    lazyCss: sum(lazy(styles)),
    scripts,
    styles,
    sized,
  };
};

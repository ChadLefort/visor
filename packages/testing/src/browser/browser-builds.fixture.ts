import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import type { BunPlugin } from 'bun';

export const BUILDS_ENV = 'VISOR_BROWSER_BUILDS';

const ROOT = join(import.meta.dir, '../../../..');

export type Built = { script: string; styles: string[] };

const PAGE = /new URL\(\s*'([^']+\.fixture\.tsx?)',\s*import\.meta\.url\s*\)(?!\.)/g;

export const findFixturePages = async () => {
  const files =
    await Bun.$`git ls-files --cached --others --exclude-standard -- '*.browser.ts' '*.fixture.ts'`
      .cwd(ROOT)
      .text();

  const pages = new Set<string>();

  for (const file of files.split('\n').filter(Boolean)) {
    const source = Bun.file(join(ROOT, file));

    if (!(await source.exists())) continue;

    const code = (await source.text())
      .split('\n')
      .filter((line) => !/^\s*(?:\*|\/\/)/.test(line))
      .join('\n');

    for (const [, page] of code.matchAll(PAGE)) {
      if (page) pages.add(relative(ROOT, join(ROOT, dirname(file), page)));
    }
  }

  return [...pages].toSorted();
};

// Vite expands the breakpoint names in @visor/ui's media.css and Bun's bundler keeps them, which no
// browser reads yet, so stylesheets get the same queries here.
const CUSTOM_MEDIA = new Map(
  Array.from(
    readFileSync(join(ROOT, 'packages/ui/src/assets/styles/media.css'), 'utf8').matchAll(
      /@custom-media\s+(--[\w-]+)\s+([^;]+);/g,
    ),
    ([, name = '', query = '']) => [name, query.trim()],
  ),
);

export const expandMedia = (css: string) =>
  css
    .replaceAll(/@custom-media\s+--[^;]*;/g, '')
    .replaceAll(/@media[^{]+/g, (prelude) =>
      prelude.replaceAll(/\((--[\w-]+)\)/g, (name, bare: string) => CUSTOM_MEDIA.get(bare) ?? name),
    );

const MEDIA_NAMES: BunPlugin = {
  name: 'media-names',
  setup: (build) => {
    build.onLoad({ filter: /\.css$/, namespace: 'file' }, async ({ path }) => ({
      contents: expandMedia(await Bun.file(path).text()),
      loader: 'css',
    }));
  },
};

// Only Vite knows these. The diff assets come ahead of this, and the rest only reach them through
// views a fixture never shows.
const VITE_IMPORTS: BunPlugin = {
  name: 'vite-imports',
  setup: (build) => {
    build.onResolve({ filter: /\?(?:inline|worker|url)$/ }, ({ path }) => ({
      path,
      namespace: 'vite-imports',
    }));
    build.onLoad({ filter: /.*/, namespace: 'vite-imports' }, () => ({
      contents: 'export default ""',
      loader: 'js',
    }));
  },
};

const buildDiffWorker = async () => {
  const worker = await Bun.build({
    entrypoints: [Bun.resolveSync('@pierre/diffs/worker/worker.js', ROOT)],
    target: 'browser',
    minify: true,
  });

  const output = worker.outputs[0];

  if (!worker.success || !output) throw new Error('Could not bundle the diff worker.');

  return output.text();
};

const diffAssets = (worker: string): BunPlugin => ({
  name: 'fixture-assets',
  setup(build) {
    build.onResolve({ filter: /\.css\?inline$/ }, ({ path, importer }) => ({
      path: Bun.resolveSync(path.replace(/\?inline$/, ''), dirname(importer)),
      namespace: 'inline-css',
    }));
    build.onLoad({ filter: /\.css$/, namespace: 'inline-css' }, async ({ path }) => ({
      contents: expandMedia(await Bun.file(path).text()),
      loader: 'text',
    }));
    build.onResolve({ filter: /\?worker$/ }, ({ path }) => ({
      path: Bun.resolveSync(path.replace(/\?worker$/, ''), ROOT),
      namespace: 'fixture-worker',
    }));
    build.onLoad({ filter: /.*/, namespace: 'fixture-worker' }, () => ({
      contents: `const url = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], {type:'text/javascript'})); export default class extends Worker { constructor() { super(url, {type:'module'}); } }`,
      loader: 'js',
    }));
  },
});

const pluginsBeside = (page: string) => page.replace(/\.fixture\.tsx?$/, '.plugins.fixture.ts');

const buildPages = async (pages: string[], plugins: BunPlugin[], directory: string) => {
  if (!pages.length) return [];

  const outdir = join(directory, 'files');

  const { metafile, success, logs } = await Bun.build({
    entrypoints: pages.map((page) => join(ROOT, page)),
    root: ROOT,
    outdir,
    target: 'browser',
    plugins,
    publicPath: '/build/',
    naming: {
      entry: '[dir]/[name].[ext]',
      chunk: '[name]-[hash].[ext]',
      asset: '[name]-[hash].[ext]',
    },
    // Vite replaces this too, and the pages run as a production build would.
    define: { 'import.meta.env.DEV': 'false' },
    metafile: true,
    throw: false,
  });

  if (!success || !metafile) {
    throw new Error([`Could not build ${pages.join(', ')}:`, ...logs.map(String)].join('\n'));
  }

  const file = (path: string) => relative(outdir, join(outdir, path));

  return Object.entries(metafile.outputs).flatMap(([script, { entryPoint, cssBundle }]) =>
    entryPoint && pages.includes(entryPoint) && script.endsWith('.js')
      ? [
          [
            entryPoint,
            { script: file(script), styles: cssBundle ? [file(cssBundle)] : [] },
          ] as const,
        ]
      : [],
  );
};

export const buildFixturePages = async (directory: string, pages?: string[]) => {
  const all = pages ?? (await findFixturePages());
  const shared = [diffAssets(await buildDiffWorker()), VITE_IMPORTS, MEDIA_NAMES];
  const own = all.filter((page) => existsSync(join(ROOT, pluginsBeside(page))));

  const built = await buildPages(
    all.filter((page) => !own.includes(page)),
    shared,
    directory,
  );

  for (const page of own) {
    const { default: plugins } = (await import(join(ROOT, pluginsBeside(page)))) as {
      default: BunPlugin[];
    };

    built.push(...(await buildPages([page], [...plugins, ...shared], directory)));
  }

  await Bun.write(join(directory, 'manifest.json'), JSON.stringify(Object.fromEntries(built)));
};

let manifest: Record<string, Built> | undefined;

export const buildsDirectory = () => {
  const directory = process.env[BUILDS_ENV];

  if (!directory) {
    throw new Error(
      `${BUILDS_ENV} isn't set: run the browser tests through Playwright's config, which makes the directory its setup projects build into.`,
    );
  }

  return directory;
};

export const prepareBuildsDirectory = () => {
  if (process.env[BUILDS_ENV]) return;

  const directory = mkdtempSync(join(tmpdir(), 'visor-browser-builds-'));

  process.env[BUILDS_ENV] = directory;
  process.on('exit', () => rmSync(directory, { recursive: true, force: true }));
};

export const appBuild = (app: 'site' | 'frame') => join(buildsDirectory(), app);

export const builtPage = (entry: string): Built => {
  manifest ??= JSON.parse(readFileSync(join(buildsDirectory(), 'manifest.json'), 'utf8')) as Record<
    string,
    Built
  >;

  const page = relative(ROOT, entry);
  const built = manifest[page];

  if (!built) {
    throw new Error(
      `${page} wasn't built before the run. Name it as \`new URL('./${page.split('/').at(-1)}', import.meta.url)\` in a *.browser.ts file or a *.fixture.ts helper, which is how the fixture pages' setup project finds the pages to build.`,
    );
  }

  return built;
};

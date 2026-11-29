import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import type { BunPlugin } from 'bun';

/**
 * Where the run's fixture builds go: Playwright's global setup builds every fixture page into it
 * before any test runs, and every worker reads it from the environment it inherits.
 */
export const BUILDS_ENV = 'VISOR_BROWSER_BUILDS';

const ROOT = join(import.meta.dir, '../../..');

/** A built page, as the fixture server serves it under `/build/`. */
export type Built = { script: string; styles: string[] };

// A page a browser test or its helpers names as a URL, rather than as a path to run.
const PAGE = /new URL\(\s*'([^']+\.fixture\.tsx?)',\s*import\.meta\.url\s*\)(?!\.)/g;

/**
 * Every fixture page the browser tests open: each `.fixture.ts(x)` that a `*.browser.ts` or a
 * `*.fixture.ts` helper names as `new URL('./Thing.fixture.tsx', import.meta.url)`, relative to the
 * repository. New files count before they're committed.
 */
export const findFixturePages = async () => {
  const files =
    await Bun.$`git ls-files --cached --others --exclude-standard -- '*.browser.ts' '*.fixture.ts'`
      .cwd(ROOT)
      .text();

  const pages = new Set<string>();

  for (const file of files.split('\n').filter(Boolean)) {
    const source = Bun.file(join(ROOT, file));

    // The index still lists a file deleted or renamed since the last commit.
    if (!(await source.exists())) continue;

    const code = (await source.text())
      .split('\n')
      .filter((line) => !/^\s*(?:\*|\/\/)/.test(line))
      .join('\n');

    for (const [, page] of code.matchAll(PAGE))
      if (page) pages.add(relative(ROOT, join(ROOT, dirname(file), page)));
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
    .replace(/@custom-media[^;]*;/g, '')
    .replace(/@media[^{]+/g, (prelude) =>
      prelude.replace(/\((--[\w-]+)\)/g, (name, bare: string) => CUSTOM_MEDIA.get(bare) ?? name),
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

/** Pierre's diff worker, bundled whole for a page to start from a blob. */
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

/** Vite's `?inline` CSS and `?worker` imports for the diff views, with the worker already built. */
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

// A page that needs stand-ins of its own names them in `Thing.plugins.fixture.ts` beside it.
const pluginsBeside = (page: string) => page.replace(/\.fixture\.tsx?$/, '.plugins.fixture.ts');

const buildPages = async (pages: string[], plugins: BunPlugin[], folder: string) => {
  if (!pages.length) return [];

  const outdir = join(folder, 'files');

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
    // It names each page's stylesheet, which pages importing the same styles share.
    metafile: true,
    throw: false,
  });

  if (!success || !metafile)
    throw new Error([`Could not build ${pages.join(', ')}:`, ...logs.map(String)].join('\n'));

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

/**
 * Builds the fixture pages into `folder`, before any test runs: the diff worker first, then every
 * page in one build, and those with stand-ins of their own each in a build of its own. Its manifest
 * says where each page's script and styles went.
 */
export const buildFixturePages = async (folder: string, pages?: string[]) => {
  const all = pages ?? (await findFixturePages());
  const shared = [diffAssets(await buildDiffWorker()), VITE_IMPORTS, MEDIA_NAMES];
  const own = all.filter((page) => existsSync(join(ROOT, pluginsBeside(page))));

  const built = await buildPages(
    all.filter((page) => !own.includes(page)),
    shared,
    folder,
  );

  // One at a time, as Bun runs its builds.
  for (const page of own) {
    const { default: plugins } = (await import(join(ROOT, pluginsBeside(page)))) as {
      default: BunPlugin[];
    };

    built.push(...(await buildPages([page], [...plugins, ...shared], folder)));
  }

  await Bun.write(join(folder, 'manifest.json'), JSON.stringify(Object.fromEntries(built)));
};

let manifest: Record<string, Built> | undefined;

/** The run's builds, which the global setup made. */
export const buildsFolder = () => {
  const folder = process.env[BUILDS_ENV];

  if (!folder)
    throw new Error(
      `${BUILDS_ENV} isn't set: run the browser tests through Playwright's config, whose global setup builds the fixture pages.`,
    );

  return folder;
};

/** A fixture page the global setup built, or an error saying why it isn't there. */
export const builtPage = (entry: string): Built => {
  manifest ??= JSON.parse(readFileSync(join(buildsFolder(), 'manifest.json'), 'utf8')) as Record<
    string,
    Built
  >;

  const page = relative(ROOT, entry);
  const built = manifest[page];

  if (!built)
    throw new Error(
      `${page} wasn't built before the run. Name it as \`new URL('./${page.split('/').at(-1)}', import.meta.url)\` in a *.browser.ts file or a *.fixture.ts helper, which is how the global setup finds the pages to build.`,
    );

  return built;
};

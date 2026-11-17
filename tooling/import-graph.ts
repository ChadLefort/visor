// Which of the repository's files a file leads to: what it imports, and what it names by path.
// `bun test --changed` and Playwright's `--only-changed` follow imports alone, so the affected runs
// use this for the tests that open a page or start code they only name.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Files every test depends on without importing them: the installed dependencies, the configs Bun
 * and TypeScript read, and what the affected runs themselves follow imports with.
 */
export const UNIMPORTED = [
  /^bun\.lock$/,
  /(^|\/)bunfig\.toml$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^tooling\/(import-graph|repo)\.ts$/,
];

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;

// A file named as a URL beside the one naming it: a fixture page a test opens, as the browser
// tests' setup finds the pages to build, a worker, or a module a test starts in its own process.
const BESIDE = /new URL\(\s*['"](\.{1,2}\/[^'"]+)['"],\s*import\.meta\.url\s*\)/g;
const CSS_IMPORT = /@import\s+(?:url\()?['"]([^'"]+)['"]/g;

// The same through the folder: `join(import.meta.dir, 'x.ts')` or `import.meta.dir + '/x.ts'`.
const IN_FOLDER =
  /(?:join|resolve)\(\s*import\.meta\.dir(?:name)?\s*,\s*['"]([^'"]+)['"]\s*\)|import\.meta\.dir(?:name)?\s*\+\s*['"]\/([^'"]+)['"]/g;

/** The files `source` names by their path from its own folder. */
export const namedBeside = (source: string) => [
  ...Array.from(source.matchAll(BESIDE), (match) => match[1]),
  ...Array.from(source.matchAll(IN_FOLDER), (match) => `./${match[1] ?? match[2]}`),
];

// A page's stand-ins for what only Vite knows sit beside it, and are built into it.
const standIns = (file: string) =>
  /\.fixture\.tsx?$/.test(file)
    ? file.replace(/\.fixture\.tsx?$/, '.plugins.fixture.ts')
    : undefined;

const loaderOf = (file: string) => (/\.[cm]?[jt]sx$/.test(file) ? 'tsx' : 'ts');

const named = (file: string, source: string) => {
  if (file.endsWith('.css')) return Array.from(source.matchAll(CSS_IMPORT), (match) => match[1]);

  if (!CODE.test(file)) return [];

  try {
    return [
      ...new Bun.Transpiler({ loader: loaderOf(file) }).scanImports(source).map(({ path }) => path),
      ...namedBeside(source),
    ];
  } catch {
    // A file Bun can't read as code names nothing this can follow.
    return [];
  }
};

// The repository's own file a name leads to; a package from node_modules isn't one.
const resolve = (root: string, name: string, folder: string) => {
  try {
    const found = Bun.resolveSync(name.replace(/\?.*$/, ''), folder);

    return found.startsWith(`${root}/`) && !found.includes('/node_modules/') ? found : undefined;
  } catch {
    return undefined;
  }
};

/**
 * What `changed` reaches, all paths relative to `folder`: `reaches(test)` whether the test, or
 * anything it imports or opens as a page, changed, reading each file once. `builds(app)` whether an
 * app built whole from the files `app` matches changed, or any package it's built from.
 */
export const changeReach = (folder: string, changed: readonly string[]) => {
  // Without a slash at its end, as the files Bun resolves are compared with it.
  const root = folder.replace(/\/+$/, '');
  const known = new Map<string, string[]>();

  const references = (file: string) => {
    const seen = known.get(file);

    if (seen) return seen;

    const found = existsSync(file)
      ? [...named(file, readFileSync(file, 'utf8')), standIns(file)].flatMap((name) => {
          const target = name ? resolve(root, name, dirname(file)) : undefined;

          return target ? [target] : [];
        })
      : [];

    known.set(file, found);

    return found;
  };

  const absolute = new Set(changed.map((file) => join(root, file)));
  const packages = changed.some((file) => file.startsWith('packages/'));

  const reaches = (test: string) => {
    const visited = new Set<string>();
    const queue = [join(root, test)];

    for (let file = queue.pop(); file; file = queue.pop()) {
      if (absolute.has(file)) return true;

      if (visited.has(file)) continue;

      visited.add(file);
      queue.push(...references(file));
    }

    return false;
  };

  const builds = (app: RegExp) => packages || changed.some((file) => app.test(file));

  return { reaches, builds };
};

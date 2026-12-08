// Which of the repository's files a file leads to: what it imports, and what it names by path.
// `bun test --changed` and Playwright's `--only-changed` follow imports alone, so the affected runs
// use this for the tests that open a page or start code they only name.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const UNIMPORTED = [
  /^bun\.lock$/,
  /(^|\/)bunfig\.toml$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^tooling\/(test-lanes\/import-graph|repo)\.ts$/,
];

const CODE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;

const BESIDE = /new URL\(\s*['"](\.{1,2}\/[^'"]+)['"],\s*import\.meta\.url\s*\)/g;
const CSS_IMPORT = /@import\s+(?:url\()?['"]([^'"]+)['"]/g;

const IN_DIRECTORY =
  /(?:join|resolve)\(\s*import\.meta\.dir(?:name)?\s*,\s*['"]([^'"]+)['"]\s*\)|import\.meta\.dir(?:name)?\s*\+\s*['"]\/([^'"]+)['"]/g;

export const namedBeside = (source: string) => [
  ...Array.from(source.matchAll(BESIDE), (match) => match[1]),
  ...Array.from(source.matchAll(IN_DIRECTORY), (match) => `./${match[1] ?? match[2]}`),
];

// A page's stand-ins for what only Vite knows sit beside it, and are built into it.
const standIns = (file: string) =>
  /\.fixture\.tsx?$/.test(file)
    ? file.replace(/\.fixture\.tsx?$/, '.plugins.fixture.ts')
    : undefined;

const loaderOf = (file: string) => (/\.[cm]?[jt]sx$/.test(file) ? 'tsx' : 'ts');

export const specifiers = (file: string, source: string) => {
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

const resolve = (root: string, name: string, directory: string) => {
  try {
    const found = Bun.resolveSync(name.replace(/\?.*$/, ''), directory);

    return found.startsWith(`${root}/`) && !found.includes('/node_modules/') ? found : undefined;
  } catch {
    return undefined;
  }
};

export const changeReach = (directory: string, changed: readonly string[]) => {
  const root = directory.replace(/\/+$/, '');
  const known = new Map<string, string[]>();

  const references = (file: string) => {
    const seen = known.get(file);

    if (seen) return seen;

    const found = existsSync(file)
      ? [...specifiers(file, readFileSync(file, 'utf8')), standIns(file)].flatMap((name) => {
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

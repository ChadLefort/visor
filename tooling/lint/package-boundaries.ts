import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join } from 'node:path';

import * as z from 'zod/mini';

/** Lowest first: a package may only import the ones before it, and never an app. */
const PACKAGE_ORDER = ['shared', 'frame-shared', 'antigravity', 'brand', 'ui', 'testing', 'editor'];

const DESIGN_SYSTEM = 'design-system';

const MAY_USE = new Map<string, readonly string[]>([
  ...PACKAGE_ORDER.map(
    (name, rank) => [`packages/${name}`, [...PACKAGE_ORDER.slice(0, rank), DESIGN_SYSTEM]] as const,
  ),
  ['packages/cli-shared', ['shared', 'brand']],
  ['apps/cli', ['shared', 'brand', 'cli-shared']],
  // oxlint-disable-next-line visor/comments -- a slow photo frame's WebView can't afford the UI's CSS and size
  ['apps/frame', ['shared', 'frame-shared', 'brand', DESIGN_SYSTEM]],
  ['apps/site', ['shared', 'frame-shared', 'brand', 'ui', DESIGN_SYSTEM]],
]);

const ANY_PACKAGE = [...PACKAGE_ORDER, DESIGN_SYSTEM];

const IMPORT =
  /((?:\bfrom|\bimport)\s+|\bimport\(\s*|\bmock\.module\(\s*|\brequire\(\s*)(['"])([^'"\n]+)\2/g;

const sourceFiles = (root: string, pattern: string) =>
  [...new Bun.Glob(pattern).scanSync({ cwd: root, dot: true })].filter(
    (path) => !/(?:^|\/)(?:node_modules|\.astro|dist)\//.test(path),
  );

export const importsOf = (source: string) =>
  [...source.matchAll(IMPORT)].flatMap((match) => (match[3] ? [match[3]] : []));

export const TEST_FILE = /\.(test|stories|fixture|browser)\.tsx?$/;

export const packageOf = (specifier: string) => {
  if (/^(?:\.|\/|~\/)/.test(specifier) || specifier.startsWith('bun:') || isBuiltin(specifier)) {
    return undefined;
  }

  const parts = specifier.split('?')[0]?.split('/') ?? [];
  const name = parts.slice(0, parts[0]?.startsWith('@') ? 2 : 1).join('/');

  return name === 'bun' ? undefined : name;
};

const TEST_ONLY_NAME = /\.(?:test|browser|fixture|visual|e2e)\.tsx?$/;

const TEST_TOOLING = [
  /^apps\/app\/e2e\//,
  /^apps\/app\/src\/build\//,
  /^apps\/app\/src\/dev-demo\.ts$/,
  /^apps\/app\/src\/test-setup\.ts$/,
  /^apps\/frame\/shots\.ts$/,
  /^apps\/site\/screenshots\//,
];

const testOnly = (file: string) =>
  TEST_ONLY_NAME.test(file) || TEST_TOOLING.some((pattern) => pattern.test(file));

const NamesSchema = z.optional(z.record(z.string(), z.string()));

const ManifestSchema = z.object({
  name: z.string(),
  dependencies: NamesSchema,
  devDependencies: NamesSchema,
});

const workspacesIn = (root: string) =>
  [...new Bun.Glob('{apps,packages}/*/package.json').scanSync({ cwd: root })].map((path) => ({
    directory: dirname(path),
    ...ManifestSchema.parse(JSON.parse(readFileSync(join(root, path), 'utf8'))),
  }));

type Workspace = ReturnType<typeof workspacesIn>[number];

const workspaceOf = (path: string) => /^(?:apps|packages)\/[^/]+/.exec(path)?.[0];

const crossing = (file: string, from: string, target: string) => {
  if (target.startsWith('apps/')) {
    const mayLoad = from.startsWith('apps/') && !MAY_USE.has(from) && TEST_FILE.test(file);

    return mayLoad ? undefined : 'imports an app';
  }

  if (target === 'packages/testing') {
    return testOnly(file) ? undefined : 'imports the test harness outside a test';
  }

  const allowed = MAY_USE.get(from) ?? ANY_PACKAGE;

  return allowed.includes(target.slice('packages/'.length))
    ? undefined
    : `imports ${target}, which ${from} may not use`;
};

const undeclared = (file: string, npm: string, workspace: Workspace) => {
  const { directory, name, dependencies, devDependencies } = workspace;
  const isSite = directory === 'apps/site';

  const isChecked = isSite || (/^packages\/[^/]+\/src\//.test(file) && npm !== name);

  if (!isChecked) return undefined;

  const declared = {
    ...dependencies,
    ...(isSite || TEST_FILE.test(file) ? devDependencies : undefined),
  };

  return Object.hasOwn(declared, npm)
    ? undefined
    : `imports ${npm}, which ${directory} doesn't declare`;
};

const importViolation = (
  file: string,
  specifier: string,
  workspace: Workspace,
  directories: ReadonlyMap<string, string>,
) => {
  const from = workspace.directory;

  if (specifier.startsWith('@visor/editor/testing/') && !TEST_FILE.test(file)) {
    return "imports the editor's test access";
  }

  if (specifier.startsWith('.')) {
    const path = join(dirname(file), specifier);
    const target = workspaceOf(path);

    if (target === from) return undefined;

    const problem = target && crossing(file, from, target);

    // oxlint-disable-next-line visor/comments -- Hutch's config bundler can't resolve package names
    return problem ?? (from === 'apps/app' ? undefined : `reaches out of ${from}`);
  }

  const npm = packageOf(specifier);

  if (!npm || npm.startsWith('astro:')) return undefined;

  const target = directories.get(npm);

  return (
    (target && target !== from ? crossing(file, from, target) : undefined) ??
    undeclared(file, npm, workspace)
  );
};

const importViolations = (root: string) => {
  const workspaces = workspacesIn(root);
  const directories = new Map(workspaces.map(({ name, directory }) => [name, directory]));

  return workspaces.flatMap((workspace) =>
    sourceFiles(root, `${workspace.directory}/**/*.{ts,tsx,astro}`).flatMap((file) =>
      importsOf(readFileSync(join(root, file), 'utf8')).flatMap((specifier) => {
        const problem = importViolation(file, specifier, workspace, directories);

        return problem ? [`${file} ${problem}: ${specifier}`] : [];
      }),
    ),
  );
};

const RUNTIME_USE = /\b(?:Buffer|Bun)\./;

const sharedRuntimeViolations = (root: string) =>
  sourceFiles(root, 'packages/{shared,frame-shared,brand}/src/**/*.{ts,tsx}').flatMap((file) => {
    if (file.endsWith('.node.ts') || TEST_FILE.test(file) || file.endsWith('.bench.ts')) {
      return [];
    }

    const source = readFileSync(join(root, file), 'utf8');
    const node = importsOf(source).find((specifier) => specifier.startsWith('node:'));

    if (node) {
      return [`${file} imports ${node} but isn't named *.node.ts`];
    }

    return RUNTIME_USE.test(source) ? [`${file} uses Buffer or Bun but isn't named *.node.ts`] : [];
  });

// fallow-ignore-next-line unused-export -- the boundary check runs only from its test in the always-run repository lane
export const packageViolations = (root: string) => [
  ...sharedRuntimeViolations(root),
  ...importViolations(root),
];

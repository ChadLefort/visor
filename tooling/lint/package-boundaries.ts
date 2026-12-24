import { existsSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';

/** Lowest first: a package may only import the ones before it, and never an app. */
const PACKAGE_ORDER = [
  'shared',
  'frame-shared',
  'antigravity',
  'brand',
  'ui',
  'testing',
  'editor',
] as const;

// The test harness sits above UI, which it renders with, yet UI's own tests use it too.
const HARNESS = 'testing';

// The design system is data every app and package may read; only its tooling imports, from packages.
const DESIGN_SYSTEM = 'design-system';

const IMPORT =
  /((?:\bfrom|\bimport)\s+|\bimport\(\s*|\bmock\.module\(\s*|\brequire\(\s*)(['"])([^'"\n]+)\2/g;

const SOURCES = new Bun.Glob('**/*.{ts,tsx}');
const SITE_SOURCES = new Bun.Glob('**/*.{ts,tsx,astro}');

const sourceFiles = (directory: string, glob = SOURCES) => {
  if (!existsSync(directory)) {
    return [];
  }

  return [...glob.scanSync({ cwd: directory, dot: true })]
    .filter(
      (path) =>
        !path
          .split('/')
          .some((part) => part === 'node_modules' || part === '.astro' || part === 'dist'),
    )
    .map((path) => join(directory, path));
};

export const importsOf = (source: string) =>
  [...source.matchAll(IMPORT)].flatMap((match) => (match[3] ? [match[3]] : []));

const namesIn = (manifest: unknown, key: 'dependencies' | 'devDependencies') => {
  const found: unknown =
    manifest && typeof manifest === 'object' ? Reflect.get(manifest, key) : undefined;

  return found && typeof found === 'object' ? Object.keys(found) : [];
};

const manifestNames = (path: string) => {
  const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));

  return {
    runtime: namesIn(manifest, 'dependencies'),
    tests: namesIn(manifest, 'devDependencies'),
  };
};

export const TEST_FILE = /\.(test|stories|fixture|browser)\.tsx?$/;

export const packageOf = (specifier: string) => {
  if (/^(?:\.|\/|~\/)/.test(specifier) || specifier.startsWith('bun:') || isBuiltin(specifier)) {
    return undefined;
  }

  const parts = specifier.split('?')[0]?.split('/') ?? [];
  const name = parts.slice(0, parts[0]?.startsWith('@') ? 2 : 1).join('/');

  return name === 'bun' ? undefined : name;
};

const layerViolations = (root: string) => {
  const violations: string[] = [];

  for (const [rank, name] of PACKAGE_ORDER.entries()) {
    const directory = join(root, 'packages', name);
    const names = manifestNames(join(directory, 'package.json'));
    const declared = new Set(names.runtime);
    // A package only its tests and fixtures use is a dev dependency, like a fake IndexedDB.
    const forTests = new Set(names.tests);
    const allowed = new Set(PACKAGE_ORDER.slice(0, rank));

    for (const file of sourceFiles(join(directory, 'src'))) {
      const at = relative(root, file);

      for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
        const sibling = /^@visor\/([^/]+)/.exec(specifier)?.[1];
        const npm = packageOf(specifier);

        if (
          specifier.startsWith('.') &&
          relative(directory, resolve(dirname(file), specifier)).startsWith('..')
        ) {
          violations.push(`${at} reaches out of its package: ${specifier}`);
        } else if (
          sibling &&
          sibling !== DESIGN_SYSTEM &&
          !(sibling === HARNESS && testOnly(at)) &&
          !PACKAGE_ORDER.some((item) => item === sibling && allowed.has(item))
        ) {
          violations.push(`${at} imports a package above it: ${specifier}`);
        } else if (npm && !declared.has(npm) && !(TEST_FILE.test(file) && forTests.has(npm))) {
          violations.push(`${at} imports ${npm}, which packages/${name} doesn't declare`);
        }
      }
    }
  }

  return violations;
};

const workspaceViolations = (root: string) => {
  const violations: string[] = [];
  const workspaces = workspacesIn(root);

  for (const directory of ['apps', 'packages']) {
    for (const file of sourceFiles(join(root, directory))) {
      for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
        const at = relative(root, file);
        const target = importTarget(at, specifier, workspaces);

        const violation =
          workspaceImportViolation(at, specifier, target) ??
          testAccessViolation(at, specifier) ??
          harnessViolation(at, specifier, target);

        if (violation) {
          violations.push(violation);
        }
      }
    }
  }

  return violations;
};

// fallow-ignore-next-line unused-export -- the boundary check runs only from its test in the always-run repository lane
export const packageViolations = (root: string) => [
  ...layerViolations(root),
  ...sharedRuntimeViolations(root),
  ...siteViolations(root),
  ...frameViolations(root),
  ...workspaceViolations(root),
];

// Shared and brand code run in client bundles too, so only `*.node.ts` files may reach for Node or Bun.
const RUNTIME_USE = /\b(?:Buffer|Bun)\./;

const sharedRuntimeViolations = (root: string) =>
  ['packages/shared/src', 'packages/frame-shared/src', 'packages/brand/src'].flatMap((directory) =>
    sourceFiles(join(root, directory)).flatMap((file) => {
      if (file.endsWith('.node.ts') || TEST_FILE.test(file) || file.endsWith('.bench.ts')) {
        return [];
      }

      const source = readFileSync(file, 'utf8');
      const at = relative(root, file);
      const node = importsOf(source).find((specifier) => specifier.startsWith('node:'));

      if (node) {
        return [`${at} imports ${node} but isn't named *.node.ts`];
      }

      return RUNTIME_USE.test(source) ? [`${at} uses Buffer or Bun but isn't named *.node.ts`] : [];
    }),
  );

/** The marketing site and its docs build on the design system and the packages it documents, never the app. */
const SITE_PACKAGES = new Set([
  '@visor/design-system',
  '@visor/ui',
  '@visor/brand',
  '@visor/shared',
  '@visor/frame-shared',
  '@visor/testing',
]);

const SITE = 'apps/site';

const siteImportViolation = (file: string, specifier: string, declared: Set<string>) => {
  const npm = packageOf(specifier);

  if (specifier.startsWith('.') && !join(dirname(file), specifier).startsWith(`${SITE}/`)) {
    return `${file} reaches out of ${SITE}: ${specifier}`;
  }

  if (npm?.startsWith('@visor/') && !SITE_PACKAGES.has(npm)) {
    return `${file} imports ${npm}; ${SITE} may only use @visor/design-system, @visor/ui, @visor/brand, @visor/shared, @visor/frame-shared and, in tests, @visor/testing`;
  }

  if (specifier.startsWith('astro:')) {
    return undefined;
  }

  if (npm && !npm.startsWith('@visor/') && !declared.has(npm)) {
    return `${file} imports ${npm}, which ${SITE}/ doesn't declare`;
  }

  return undefined;
};

const siteViolations = (root: string) => {
  const directory = join(root, SITE);

  if (!existsSync(join(directory, 'package.json'))) {
    return [];
  }

  const names = manifestNames(join(directory, 'package.json'));
  const declared = new Set([...names.runtime, ...names.tests]);

  return sourceFiles(directory, SITE_SOURCES).flatMap((file) => {
    const at = relative(root, file);

    return importsOf(readFileSync(file, 'utf8')).flatMap(
      (specifier) => siteImportViolation(at, specifier, declared) ?? [],
    );
  });
};

/**
 * The frame's page runs in a slow photo frame's WebView, so it reads only the wire contract, the
 * brand and the design system: no UI, editor or app code, whose CSS and size it can't afford.
 */
const FRAME_PACKAGES = new Set([
  '@visor/shared',
  '@visor/frame-shared',
  '@visor/brand',
  '@visor/design-system',
]);

const FRAME = 'apps/frame';

const frameImportViolation = (file: string, specifier: string) => {
  const npm = packageOf(specifier);

  if (!npm?.startsWith('@visor/') || npm === '@visor/frame' || FRAME_PACKAGES.has(npm)) {
    return undefined;
  }

  if (npm === '@visor/testing' && testOnly(file)) {
    return undefined;
  }

  return `${file} imports ${npm}; ${FRAME} may only use @visor/shared, @visor/frame-shared, @visor/brand and @visor/design-system`;
};

const frameViolations = (root: string) =>
  sourceFiles(join(root, FRAME)).flatMap((file) => {
    const at = relative(root, file);

    return importsOf(readFileSync(file, 'utf8')).flatMap(
      (specifier) => frameImportViolation(at, specifier) ?? [],
    );
  });

/** The editor's `testing/*` opens all of its source, so only tests and fixtures may use it. */
const testAccessViolation = (file: string, specifier: string) =>
  specifier.startsWith('@visor/editor/testing/') && !TEST_FILE.test(file)
    ? `${file} imports the editor's test access: ${specifier}`
    : undefined;

// Tests, fixtures and end-to-end suites by name, and the test setup and tooling that drive Chrome.
const TEST_ONLY_NAME = /\.(?:test|browser|fixture|visual|e2e)\.tsx?$/;

const TEST_TOOLING = [
  /^apps\/app\/e2e\//,
  /^apps\/app\/src\/build\//,
  /^apps\/app\/src\/dev-demo\.ts$/,
  /^apps\/app\/src\/test-setup\.ts$/,
  /^apps\/frame\/shots\.ts$/,
  /^apps\/site\/screenshots\//,
  /^packages\/testing\//,
];

const testOnly = (file: string) =>
  TEST_ONLY_NAME.test(file) || TEST_TOOLING.some((pattern) => pattern.test(file));

const harnessViolation = (file: string, specifier: string, target: string | undefined) =>
  target !== undefined && workspaceOf(target) === `packages/${HARNESS}` && !testOnly(file)
    ? `${file} imports the test harness outside a test: ${specifier}`
    : undefined;

const workspacesIn = (root: string) =>
  new Map(
    [...new Bun.Glob('{apps,packages}/*/package.json').scanSync({ cwd: root })].flatMap((path) => {
      const name: unknown = Reflect.get(JSON.parse(readFileSync(join(root, path), 'utf8')), 'name');

      return typeof name === 'string' ? [[name, dirname(path)] as const] : [];
    }),
  );

const workspaceOf = (path: string) => /^(?:apps|packages)\/[^/]+/.exec(path)?.[0];

const importTarget = (file: string, specifier: string, workspaces: Map<string, string>) => {
  if (specifier.startsWith('.')) {
    return join(dirname(file), specifier);
  }

  // Every workspace's `~/` is its own `src`.
  if (specifier.startsWith('~/')) {
    const workspace = workspaceOf(file);

    return workspace && `${workspace}/src/${specifier.slice(2)}`;
  }

  const npm = packageOf(specifier);

  if (!npm?.startsWith('@visor/')) {
    return undefined;
  }

  return workspaces.get(npm);
};

const CLI_CODE = new Set(['apps/cli', 'packages/cli-shared']);
const CLI_PACKAGES = new Set(['packages/shared', 'packages/brand', 'packages/cli-shared']);

/**
 * Apps import packages, never other apps, and packages never import apps. The CLI's shared code is
 * for the CLI alone, and the CLI uses no other package but `@visor/shared` and `@visor/brand`, and in
 * its tests the harness, `@visor/testing`. Only tests and fixtures may reach another app.
 */
const workspaceImportViolation = (file: string, specifier: string, target: string | undefined) => {
  const importer = workspaceOf(file);
  const workspace = target === undefined ? undefined : workspaceOf(target);

  if (!importer || !workspace || workspace === importer) {
    return undefined;
  }

  if (workspace.startsWith('apps/')) {
    if (!importer.startsWith('apps/')) {
      return `${file} imports an app: ${specifier}`;
    }

    // A test may load another app as it ships, like the app's tests with the real extension.
    return TEST_FILE.test(file) ? undefined : `${file} imports another app: ${specifier}`;
  }

  if (
    CLI_CODE.has(importer) &&
    !CLI_PACKAGES.has(workspace) &&
    !(workspace === 'packages/testing' && TEST_FILE.test(file))
  ) {
    return `${file} imports a package the CLI doesn't share, outside packages/shared and packages/brand: ${specifier}`;
  }

  if (!CLI_CODE.has(importer) && workspace === 'packages/cli-shared') {
    return `${file} imports the CLI's code: ${specifier}`;
  }

  return undefined;
};

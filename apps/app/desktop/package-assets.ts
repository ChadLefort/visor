import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  symlink,
} from 'node:fs/promises';
import { createRequire, isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, sep } from 'node:path';

import { nodeFileTrace } from '@vercel/nft';
import { PRODUCTION_DEFINE } from '@visor/shared/build/production-build';
import { isMissing } from '@visor/shared/fs-errors';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';
import type { BunPlugin } from 'bun';
import * as z from 'zod/mini';

import { RESOURCE_PACKAGES } from '../src/build/server-externals';
import { allowedResourcePath } from './resources';
import {
  HOST_PACKAGES,
  OPTIONAL_RUNTIME_IMPORTS,
  PACKAGE_NAME,
  workspacePackages,
} from './stage-manifest';

const PackageSchema = z.object({
  name: z.string(),
  dependencies: z.optional(z.unknown()),
  optionalDependencies: z.optional(z.unknown()),
  peerDependencies: z.optional(z.unknown()),
  peerDependenciesMeta: z.catch(
    z.record(
      z.string(),
      z.catch(z.object({ optional: z.optional(z.unknown()) }), { optional: undefined }),
    ),
    {},
  ),
});

const DependenciesSchema = z.optional(z.union([JsonObjectSchema, z.array(z.unknown())]));

const packageData = async (path: string) => {
  const value = parseOrThrow(
    PackageSchema,
    await Bun.file(join(path, 'package.json')).json(),
    () => new Error('Invalid dependency metadata.'),
  );

  const names = (key: 'dependencies' | 'optionalDependencies' | 'peerDependencies') =>
    Object.keys(
      parseOrThrow(DependenciesSchema, value[key], () => new Error('Invalid dependency map.')) ??
        {},
    );

  const peers = names('peerDependencies').filter(
    (name) => value.peerDependenciesMeta[name]?.optional !== true,
  );

  return {
    name: value.name,
    required: [...names('dependencies'), ...peers],
    optional: names('optionalDependencies'),
  };
};

const resolvePackage = async (name: string, from: string, root: string) => {
  if (!PACKAGE_NAME.test(name)) throw new Error('Invalid package name.');

  let directory = from;

  while (directory.startsWith(root)) {
    const candidate = join(directory, 'node_modules', name);

    try {
      if ((await stat(join(candidate, 'package.json'))).isFile()) return await realpath(candidate);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }

    if (directory === root) break;

    directory = dirname(directory);
  }
};

type CopyContext = {
  root: string;
  destination: string;
  visited: Set<string>;
  copied: string[];
  bundled: Set<string>;
};

const isRuntimeModule = (name: string) =>
  isBuiltin(name) || name === 'bun' || name.startsWith('bun:');

// The Code view's language server: tsc loads the lib declarations beside its binary.
const readsOwnFiles = (name: string) => name.startsWith('@typescript/typescript-');

const TEST_DIRECTORIES = new Set(['test', 'tests', '__tests__']);
const DECLARATION = /\.d\.[cm]?ts$/;
const PACKAGE_DOC = /^(?:readme|changelog|history)(?:[.-].*)?\.(?:md|markdown)$/i;

const unused = (local: string) => {
  const parts = local.split(sep);
  const name = parts.at(-1) ?? '';

  return TEST_DIRECTORIES.has(parts[0] ?? '') || DECLARATION.test(name) || PACKAGE_DOC.test(name);
};

const productionFilter = (dependency: string, trim: boolean) => async (path: string) => {
  const local = relative(dependency, path);

  if (
    local &&
    (!allowedResourcePath(local) ||
      local.split(sep).includes('node_modules') ||
      local.endsWith('.map') ||
      (trim && unused(local)))
  ) {
    return false;
  }

  if ((await lstat(path)).isSymbolicLink()) {
    throw new Error('Production package contains a symlink.');
  }

  return true;
};

const copyPackage = async (dependency: string, target: string, trim: boolean) => {
  await mkdir(dirname(target), { recursive: true });
  await cp(dependency, target, {
    recursive: true,
    dereference: true,
    filter: productionFilter(dependency, trim),
  });
};

const visitDependencies = async (context: CopyContext, directory: string, entries?: string[]) => {
  const { root, visited, copied } = context;
  const data = entries ? { required: entries, optional: [] } : await packageData(directory);

  for (const [name, optional] of [
    ...data.required.map((name) => [name, false] as const),
    ...data.optional.map((name) => [name, true] as const),
  ]) {
    if (isRuntimeModule(name)) {
      continue;
    }

    const dependency = await resolvePackage(name, directory, root);

    if (!dependency) {
      if (optional) continue;

      throw new Error(`Missing production dependency: ${name}`);
    }

    const path = relative(root, dependency);

    if (!path.startsWith(`node_modules${sep}`) || !allowedResourcePath(path)) {
      throw new Error('Dependency escapes local installation.');
    }

    if (visited.has(dependency) || context.bundled.has(path.split(sep).join('/'))) continue;

    visited.add(dependency);
    await copyPackage(dependency, join(context.destination, path), !readsOwnFiles(name));
    copied.push(path.split(sep).join('/'));
    await visitDependencies(context, dependency);
  }
};

export const linkDependencies = async (source: string, project: string) => {
  const installed = join(source, 'node_modules');
  const linked = join(project, 'node_modules');
  const workspaces = await workspacePackages(project);

  await mkdir(linked, { recursive: true });

  for (const name of await readdir(installed)) {
    if (name.startsWith('@')) {
      await mkdir(join(linked, name));

      await Promise.all(
        (await readdir(join(installed, name)))
          .filter((child) => !workspaces.has(`${name}/${child}`))
          .map((child) => symlink(join(installed, name, child), join(linked, name, child))),
      );
    } else if (!workspaces.has(name)) {
      await symlink(join(installed, name), join(linked, name));
    }
  }

  for (const [name, directory] of workspaces) {
    await mkdir(dirname(join(linked, name)), { recursive: true });
    await symlink(join(project, directory), join(linked, name));
  }
};

export const copyProductionDependencies = async (
  source: string,
  destination: string,
  entryPackages?: string[],
  bundled: string[] = [],
) => {
  const root = await realpath(source);
  const copied: string[] = [];

  await visitDependencies(
    {
      root,
      destination,
      visited: new Set<string>(),
      copied,
      bundled: new Set(bundled.map((name) => `node_modules/${name}`)),
    },
    root,
    entryPackages,
  );

  return copied.sort();
};

type ResourcePackage = (typeof RESOURCE_PACKAGES)[number];

const isResourcePackage = (name: string): name is ResourcePackage =>
  RESOURCE_PACKAGES.some((resource) => resource === name);

type Untraceable = {
  scripts?: string[];
  imports?: string[];
  files?: string[];
};

const AI = '@earendil-works/pi-ai/dist';
const AGENT = '@earendil-works/pi-coding-agent';
const HUB = 'expo-device-hub';

const OAUTH_FLOWS = [
  'anthropic',
  'openai-codex',
  'openai-chatgpt',
  'github-copilot',
  'openrouter',
  'kimi-coding',
  'meta',
  'xai',
  'radius',
];

export const UNTRACEABLE: Partial<Record<ResourcePackage, Untraceable>> = {
  '@earendil-works/pi-ai': {
    // Imported by a computed path so that bundlers stop there.
    imports: [
      ...OAUTH_FLOWS.map((flow) => `${AI}/auth/oauth/${flow}.js`),
      `${AI}/api/bedrock-converse-stream.js`,
    ],
  },
  '@earendil-works/pi-codemode': {
    // Found with createRequire().resolve, which the tracer doesn't follow.
    files: ['quickjs-wasi/{package.json,quickjs.wasm}'],
  },
  '@earendil-works/pi-coding-agent': {
    // Its extension loader hands this to extensions by path, for their pi-ai imports.
    imports: [`${AGENT}/dist/core/extensions/pi-ai-extension-view.js`],
    // oxlint-disable-next-line visor/comments
    // Its model reads its README, docs, examples and changelog; it finds those, its themes and its
    // export page from its package directory.
    files: [
      `${AGENT}/{README.md,CHANGELOG.md}`,
      `${AGENT}/{docs,examples}/**`,
      `${AGENT}/dist/modes/interactive/theme/*.json`,
      `${AGENT}/dist/modes/interactive/assets/**`,
      `${AGENT}/dist/core/export-html/template.*`,
      `${AGENT}/dist/core/export-html/vendor/**`,
    ],
  },
  'expo-device-hub': {
    // Visor starts the hub by path.
    scripts: [`${HUB}/dist/server/cli.mjs`],
    // oxlint-disable-next-line visor/comments
    // Its web pages are served as whole directories, and the simulator server starts its helpers by
    // computed paths.
    files: [
      `${HUB}/dist/client/**`,
      `${HUB}/vendor/serve-emu/dist/ui/**`,
      `${HUB}/vendor/serve-sim/dist/{bin,simax}/**`,
    ],
  },
};

// The visor CLI starts it by path, and it's one prebuilt file that finds its scripts by computed
// paths, so it ships as it is.
const WHOLE = new Set<string>(['@devcontainers/cli']);

// Pi's extension loader hands these to the owner's Pi packages by path, so the bundles and the
// extensions share one copy of each, shipped whole.
const SHARED_PACKAGES = [
  'typebox',
  'jiti',
  '@earendil-works/pi-tui',
  '@earendil-works/pi-agent-core',
];

// Native addons, which load their library from beside their JavaScript.
const NATIVE_PACKAGES = ['node-datachannel'];

export const packageOf = (specifier: string) =>
  /^[./]/.test(specifier) || isRuntimeModule(specifier.replace(/\/$/, ''))
    ? undefined
    : specifier
        .split('/')
        .slice(0, specifier.startsWith('@') ? 2 : 1)
        .join('/');

const OWN_PLACE =
  /\bimport\.meta\.(url|dir|dirname|filename|path)\b|(?<![\w$.])(__dirname|__filename)(?![\w$])/g;

// The bundle file's own URL leads back to node_modules, from where the module's original place is
// rebuilt when it runs: Bun writes __dirname and import.meta.dir in as the build machine's path.
const NODE_MODULES_URL =
  'import.meta.url.slice(0,import.meta.url.lastIndexOf("/node_modules/")+14)';

const placeOf = (local: string) => {
  const url = (path: string) =>
    `(${NODE_MODULES_URL}+${JSON.stringify(path.split('/').map(encodeURIComponent).join('/'))})`;

  return {
    url: url(local),
    file: `Bun.fileURLToPath(${url(local)})`,
    directory: `Bun.fileURLToPath(${url(dirname(local))})`,
  };
};

const declares = (text: string, name: string) =>
  new RegExp(`\\b(?:var|let|const|function)\\s+${name}\\b`).test(text);

const LOADERS = new Map<string, 'ts' | 'tsx' | 'jsx'>([
  ['.ts', 'ts'],
  ['.mts', 'ts'],
  ['.cts', 'ts'],
  ['.tsx', 'tsx'],
  ['.jsx', 'jsx'],
]);

const loaderOf = (path: string) => LOADERS.get(extname(path)) ?? 'js';

// Bun drops an entry's `export * from` a module outside the bundle when it splits, so those are
// spelled out, by name, from what the module exports when it's loaded here.
const STAR_EXPORT = /export\s*\*\s*from\s*(['"])([^'"./][^'"]*)\1/g;

const spellStarExports = async (text: string, path: string) => {
  const stars = [...text.matchAll(STAR_EXPORT)];

  if (!stars.length) return text;

  const own = new Set(new Bun.Transpiler({ loader: loaderOf(path) }).scan(text).exports);
  const spelled = new Map<string, string>();

  for (const [statement, quote, specifier] of stars) {
    const namespace: unknown = await import(Bun.resolveSync(specifier ?? '', dirname(path)));

    const keys = typeof namespace === 'object' && namespace !== null ? Object.keys(namespace) : [];

    const names = keys.filter(
      (name) => name !== 'default' && !own.has(name) && /^[A-Za-z_$][\w$]*$/.test(name),
    );

    spelled.set(statement, `export { ${names.join(', ')} } from ${quote}${specifier}${quote}`);
  }

  return text.replace(STAR_EXPORT, (statement) => spelled.get(statement) ?? statement);
};

const rewrites = (modules: string, loaded: Set<string>): BunPlugin => ({
  name: 'visor-package-rewrites',
  setup(build) {
    build.onLoad({ filter: /\.json$/ }, ({ path }) => {
      loaded.add(relative(modules, path));

      return undefined;
    });

    build.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path }) => {
      const local = relative(modules, path).split(sep).join('/');

      loaded.add(local);

      if (local.startsWith('..')) return undefined;

      const original = await Bun.file(path).text();
      const text = await spellStarExports(original, path);

      if (text.search(OWN_PLACE) < 0 && text === original) return undefined;

      const place = placeOf(local);

      const own = {
        __dirname: declares(text, '__dirname'),
        __filename: declares(text, '__filename'),
      };

      const contents = text.replace(OWN_PLACE, (match, meta?: string, name?: string) => {
        if (meta === 'url') return place.url;

        if (meta === 'dir' || meta === 'dirname') return place.directory;

        if (meta) return place.file;

        if (name === '__dirname') return own.__dirname ? match : place.directory;

        return own.__filename ? match : place.file;
      });

      return { contents, loader: loaderOf(path) };
    });
  },
});

// readable-stream asks for npm's copy of this builtin by a trailing slash, which Bun can't resolve;
// the builtin does the same job.
const builtinDecoder: BunPlugin = {
  name: 'visor-string-decoder',
  setup(build) {
    build.onResolve({ filter: /^string_decoder\/$/ }, () => ({
      path: 'string_decoder',
      external: true,
    }));
  },
};

const ModuleManifestSchema = z.object({ type: z.literal('module') });

const isCommonJs = async (file: string): Promise<boolean> => {
  if (file.endsWith('.cjs')) return true;

  if (!file.endsWith('.js')) return false;

  for (
    let directory = dirname(file);
    directory !== dirname(directory);
    directory = dirname(directory)
  ) {
    const manifest = Bun.file(join(directory, 'package.json'));

    if (await manifest.exists()) {
      return !z.safeParse(ModuleManifestSchema, await manifest.json()).success;
    }
  }

  return true;
};

const RESERVED = new Set(
  'await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield'.split(
    ' ',
  ),
);

// A bundled CommonJS module exports only its default, so its names come from loading it here.
const facade = (file: string) => {
  const loaded: unknown = createRequire(import.meta.url)(file);

  const keys =
    (typeof loaded === 'object' && loaded !== null) || typeof loaded === 'function'
      ? Object.keys(loaded)
      : [];

  const names = keys.filter((name) => /^[A-Za-z_$][\w$]*$/.test(name) && !RESERVED.has(name));

  return `import m from ${JSON.stringify(file)};\nexport default m;\nexport const { ${names.join(', ')} } = m;\n`;
};

const builtPath = (local: string) => local.replace(/\.[cm]?[jt]sx?$/, '.js');

type BundleContext = {
  modules: string;
  destination: string;
  name: ResourcePackage;
  shared: Set<string>;
  folded: Map<string, Set<string>>;
  loaded: Set<string>;
};

const externalsOf = ({ name, shared }: BundleContext) =>
  [
    ...RESOURCE_PACKAGES,
    ...HOST_PACKAGES,
    ...OPTIONAL_RUNTIME_IMPORTS,
    ...shared,
    ...NATIVE_PACKAGES,
  ].filter((external) => external !== name);

const fromModules = (path: string) => path.split('node_modules/').at(-1) ?? path;

const bundle = async (
  context: BundleContext,
  entrypoints: string[],
  root: string,
  splitting: boolean,
) => {
  const { metafile } = await Bun.build({
    entrypoints,
    root,
    outdir: context.destination,
    target: 'bun',
    format: 'esm',
    define: PRODUCTION_DEFINE,
    splitting,
    // Names stay as written: errors, logs and some libraries go by a class's or function's name.
    minify: { whitespace: true, syntax: true },
    metafile: true,
    naming: {
      entry: '[dir]/[name].[ext]',
      chunk: `${context.name}/chunks/[name]-[hash].[ext]`,
      asset: `${context.name}/assets/[name]-[hash].[ext]`,
    },
    external: externalsOf(context).flatMap((external) => [external, `${external}/*`]),
    plugins: [rewrites(context.modules, context.loaded), builtinDecoder],
  });

  const inputs = Object.values(metafile?.inputs ?? {});

  for (const path of context.loaded) {
    const owner = packageOf(fromModules(path));

    if (owner && owner !== context.name) {
      context.folded.set(owner, (context.folded.get(owner) ?? new Set()).add(context.name));
    }
  }

  // Bun spells a require it keeps as a call of its own helper, so only the build knows them all.
  return inputs.flatMap((input) =>
    input.imports.filter(({ external }) => external).map(({ path }) => path),
  );
};

const bundleImports = async (context: BundleContext, entries: string[]) => {
  const separate = await Promise.all(entries.map(isCommonJs));
  const modules = entries.filter((_, index) => !separate[index]);
  const externals = modules.length ? await bundle(context, modules, context.modules, true) : [];
  const facades = await mkdtemp(join(tmpdir(), 'visor-facades-'));

  try {
    for (const entry of entries.filter((_, index) => separate[index])) {
      const path = join(facades, relative(context.modules, entry));

      await Bun.write(path, facade(entry));
      externals.push(...(await bundle(context, [path], facades, false)));
    }
  } finally {
    await rm(facades, { recursive: true, force: true });
  }

  return externals;
};

// Workers and scripts start by path, so each goes alone and keeps its name.
const bundleScript = async (context: BundleContext, script: string) => {
  const externals = await bundle(context, [join(context.modules, script)], context.modules, false);

  if (builtPath(script) !== script) {
    await rename(join(context.destination, builtPath(script)), join(context.destination, script));
  }

  return externals;
};

const copyFiles = async (modules: string, destination: string, patterns: string[]) => {
  for (const pattern of patterns) {
    let found = false;

    for await (const path of new Bun.Glob(pattern).scan({ cwd: modules })) {
      found = true;
      await mkdir(dirname(join(destination, path)), { recursive: true });
      await cp(join(modules, path), join(destination, path));
    }

    if (!found) throw new Error(`No file matches ${pattern}.`);
  }
};

const writeManifest = async (context: BundleContext, entries: Map<string, string>) => {
  const { modules, destination, name } = context;

  const data = parseOrThrow(
    JsonObjectSchema,
    await Bun.file(join(modules, name, 'package.json')).json(),
    () => new Error(`Invalid package metadata: ${name}`),
  );

  const exports = Object.fromEntries(
    [...entries].map(([specifier, entry]) => [
      specifier === name ? '.' : `./${specifier.slice(name.length + 1)}`,
      `./${relative(name, builtPath(relative(modules, entry)))}`,
    ]),
  );

  const manifest = {
    ...data,
    type: 'module',
    main: undefined,
    exports: { ...exports, './package.json': './package.json' },
  };

  await Bun.write(
    join(destination, name, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
};

const consumersFirst = async (modules: string) => {
  const uses = new Map(
    await Promise.all(
      RESOURCE_PACKAGES.map(async (name) => {
        const data = await packageData(join(modules, name));

        return [name, [...data.required, ...data.optional].filter(isResourcePackage)] as const;
      }),
    ),
  );

  const order: ResourcePackage[] = [];

  while (order.length < RESOURCE_PACKAGES.length) {
    const next = RESOURCE_PACKAGES.filter(
      (name) =>
        !order.includes(name) &&
        RESOURCE_PACKAGES.every(
          (consumer) =>
            consumer === name || order.includes(consumer) || !uses.get(consumer)?.includes(name),
        ),
    );

    if (!next.length) throw new Error('Resource packages import each other in a cycle.');

    order.push(...next);
  }

  return order;
};

// The tracer parses JavaScript, so TypeScript reaches it with its types taken out.
const readSource = async (path: string) => {
  const source = Bun.file(path);

  if (!(await source.exists())) return null;

  const text = await source.text();

  return /\.[cm]?tsx?$/.test(path) && !DECLARATION.test(path)
    ? new Bun.Transpiler({ loader: loaderOf(path), trimUnusedImports: false }).transformSync(text)
    : text;
};

const closureOf = async (
  context: BundleContext,
  directory: string,
  directories = new Set<string>(),
): Promise<Set<string>> => {
  if (directories.has(directory)) return directories;

  directories.add(directory);

  const external = externalsOf(context);
  const data = await packageData(directory);

  for (const name of [...data.required, ...data.optional]) {
    if (isRuntimeModule(name)) continue;

    const dependency = await resolvePackage(name, directory, dirname(context.modules));

    // Seen, so a module that loads it by name says it ships, but not followed, since it ships on
    // its own.
    if (dependency && external.includes(name)) directories.add(dependency);
    else if (dependency) await closureOf(context, dependency, directories);
  }

  return directories;
};

const trace = async (context: BundleContext, entries: string[]) => {
  const { modules, name } = context;
  const directories = [...(await closureOf(context, join(modules, name)))];

  const inside = (path: string) =>
    directories.some((directory) => path === directory || path.startsWith(`${directory}/`));

  const { fileList, reasons } = await nodeFileTrace(entries, {
    base: modules,
    conditions: ['bun', 'import', 'node'],
    readFile: readSource,
    // Past the package and its dependencies, the tracer follows any path a module builds, as far
    // as the whole disk.
    ignore: (path) => !inside(join(modules, path)),
  });

  return [...fileList].map((path) => ({ path, parents: [...(reasons.get(path)?.parents ?? [])] }));
};

const SCRIPT = /\.[cm]?[jt]sx?$/;

const bundlePackage = async (context: BundleContext, imported: string[], scripts: string[]) => {
  const { modules, destination, name, loaded } = context;
  const externals = await bundleImports(context, imported);
  const started = new Set<string>();

  const isExternal = (path: string) => {
    const owner = packageOf(fromModules(path)) ?? '';

    return (
      externalsOf(context).includes(owner) || externals.some((used) => packageOf(used) === owner)
    );
  };

  const traceAll = () =>
    trace(context, [...imported, ...[...started].map((path) => join(modules, path))]);

  const start = async (script: string) => {
    started.add(script);
    externals.push(...(await bundleScript(context, script)));
  };

  for (const script of scripts) await start(script);

  // What a bundled module reaches in its own package but its bundle didn't take in, it reaches by
  // path: a worker, a script or a file it reads. Across packages it's an import by name, which the
  // tracer may resolve to another build of the package than Bun did.
  const byPath = async () =>
    (await traceAll())
      .filter(
        ({ path, parents }) =>
          !loaded.has(path) &&
          !started.has(path) &&
          !isExternal(path) &&
          parents.some(
            (parent) =>
              loaded.has(parent) && packageOf(fromModules(parent)) === packageOf(fromModules(path)),
          ),
      )
      .map(
        (item) => (
          /^(openai|@anthropic-ai\/sdk)\/index/.test(item.path) &&
            console.error('VIA', item.path, item.parents.join(',')),
          item
        ),
      )
      .map(({ path }) => path);

  for (;;) {
    const pending = (await byPath()).filter((path) => SCRIPT.test(path) && !DECLARATION.test(path));

    if (!pending.length) break;

    for (const script of pending) await start(script);
  }

  const reached = (await traceAll()).map(({ path }) => path);

  const files = (await byPath()).filter(
    (path) => !SCRIPT.test(path) && !path.endsWith('.map') && !path.endsWith('/package.json'),
  );

  // Another package's manifest goes beside the files of it that ship, so they resolve by name.
  const manifests = reached.filter(
    (path) =>
      path.endsWith('/package.json') &&
      packageOf(fromModules(path)) !== name &&
      [...files, ...started].some((file) => file.startsWith(`${dirname(path)}/`)),
  );

  await copyFiles(modules, destination, [...files, ...manifests]);

  return [
    ...externals,
    ...reached.filter(isExternal).map((path) => packageOf(fromModules(path)) ?? path),
  ];
};

type Pass = { modules: string; imports: string[]; destination: string; shared: Set<string> };

const bundlePass = async ({ modules, imports, destination, shared }: Pass) => {
  const wanted = new Map(RESOURCE_PACKAGES.map((name) => [name, new Set<string>()]));
  const runtime = new Set<string>();
  const bundled: string[] = [];
  const done = new Set<string>();
  const folded = new Map<string, Set<string>>();

  const note = (path: string) => {
    const name = packageOf(path);

    if (!name || OPTIONAL_RUNTIME_IMPORTS.has(name)) return;

    if (!isResourcePackage(name)) runtime.add(name);
    else if (done.has(name)) throw new Error(`${path} was found after ${name} was bundled.`);
    else wanted.get(name)?.add(path);
  };

  imports.forEach(note);

  for (const name of await consumersFirst(modules)) {
    done.add(name);

    if (WHOLE.has(name)) {
      runtime.add(name);
      continue;
    }

    const extra = UNTRACEABLE[name] ?? {};

    const entries = new Map(
      await Promise.all(
        [...(wanted.get(name) ?? [])].map(
          async (specifier) =>
            [specifier, await realpath(Bun.resolveSync(specifier, dirname(modules)))] as const,
        ),
      ),
    );

    const imported = [
      ...new Set([
        ...entries.values(),
        ...(extra.imports ?? []).map((path) => join(modules, path)),
      ]),
    ];

    if (!imported.length && !extra.scripts?.length) continue;

    const context = { modules, destination, name, shared, folded, loaded: new Set<string>() };

    (await bundlePackage(context, imported, extra.scripts ?? [])).forEach(note);
    await copyFiles(modules, destination, extra.files ?? []);
    await writeManifest(context, entries);

    for (const optional of (await packageData(join(modules, name))).optional) {
      if (await Bun.file(join(modules, optional, 'package.json')).exists()) runtime.add(optional);
    }

    bundled.push(name);
  }

  return { bundled, runtime, folded };
};

const scanner = new Bun.Transpiler({ loader: 'js' });

const importsUnder = async (sources: string[]) => {
  const imports: string[] = [];

  for (const source of sources) {
    for await (const path of new Bun.Glob('**/*.{js,mjs}').scan({ cwd: source })) {
      for (const { path: imported } of scanner.scanImports(
        await Bun.file(join(source, path)).text(),
      )) {
        imports.push(imported);
      }
    }
  }

  return imports;
};

const bundleShared = async (
  modules: string,
  imports: string[],
  shared: Set<string>,
  target: string,
) => {
  for (;;) {
    const pass = await mkdtemp(join(tmpdir(), 'visor-bundles-'));

    try {
      const result = await bundlePass({ modules, imports, destination: pass, shared });

      // One two bundles fold in ships whole instead, so there's one copy of it, as before bundling.
      const twice = [...result.folded].filter(([, by]) => by.size > 1).map(([name]) => name);

      if (!twice.length) {
        await cp(pass, target, { recursive: true });

        return result;
      }

      twice.forEach((name) => shared.add(name));
    } finally {
      await rm(pass, { recursive: true, force: true });
    }
  }
};

export const stageNodeModules = async (
  repository: string,
  sources: string[],
  destination: string,
  roots: string[],
) => {
  const modules = await realpath(join(repository, 'node_modules'));
  const imports = await importsUnder(sources);
  const shared = new Set(SHARED_PACKAGES);
  const target = join(destination, 'node_modules');

  for (;;) {
    const { bundled, runtime, folded } = await bundleShared(modules, imports, shared, target);

    // Bun keeps a require it can't resolve when a try around it copes, as with an optional
    // integration that isn't installed.
    const installed = await Promise.all(
      [...runtime].map((name) => Bun.file(join(modules, name, 'package.json')).exists()),
    );

    const whole = [
      ...roots,
      ...[...runtime].filter((name, index) => installed[index] || shared.has(name)),
    ];

    const copied = await copyProductionDependencies(
      repository,
      destination,
      [...new Set(whole)].filter((name) => !bundled.includes(name)),
      bundled,
    );

    const twin = copied
      .map((path) => packageOf(path.split('node_modules/').at(-1) ?? ''))
      .filter((name): name is string => name !== undefined && folded.has(name));

    if (!twin.length) return;

    twin.forEach((name) => shared.add(name));
    await rm(target, { recursive: true, force: true });
  }
};

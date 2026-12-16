import { realpathSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';

import { readRepositorySkills } from '@visor/cli-shared/features/skills/bundled';
import { isAotAdvisory, PRODUCTION_DEFINE } from '@visor/shared/build/production-build';
import { minify } from 'rolldown/utils';

import { bundledInputs, duplicatePackages } from './duplicate-packages';
import { nativeDefines } from './native-libc';

const sharedOptions = (entrypoint: string) =>
  ({
    entrypoints: [entrypoint],
    target: 'bun',
    define: {
      ...PRODUCTION_DEFINE,
      ...nativeDefines(process.platform, process.report.getReport()),
    },
    reactCompiler: true,
    // Bun defaults server targets to SSR output, which strips the state, effects and refs a TUI runs on.
    reactCompilerOutputMode: 'client',
    format: 'esm',
    metafile: true,
    throw: false,
  }) satisfies Bun.BuildConfig;

const cliBuildOptions = (entrypoint: string, outfile: string): Bun.BuildConfig => ({
  ...sharedOptions(entrypoint),
  plugins: [embedBundledSkills, standIns],
  compile: {
    outfile,
    aot: true,
    functionSource: false,
    autoloadDotenv: false,
    autoloadBunfig: false,
    autoloadPackageJson: false,
    autoloadTsconfig: false,
  },
  minify: { whitespace: true, syntax: true },
});

// OpenTUI imports every platform's native package, but only this host's is installed.
const otherPlatforms: Bun.BunPlugin = {
  name: 'other-platforms',
  setup(build) {
    build.onResolve({ filter: /^@opentui\/core-/ }, ({ path, importer }) => {
      try {
        Bun.resolveSync(path, dirname(importer));

        return undefined;
      } catch {
        return { path, external: true };
      }
    });
  },
};

const inPackages = (names: string[]) => {
  const separator = String.raw`[\\/]`;

  const packages = names.map((name) =>
    name.replaceAll('.', String.raw`\.`).replace('/', separator),
  );

  return new RegExp(`${separator}node_modules${separator}(?:${packages.join('|')})${separator}`);
};

// What visor never runs, stood in for so the bundle doesn't carry it: Pi's image tools' photon,
// which would also bake in the build machine's path; the model providers' SDKs, which only a chat
// streams; jiti, which loads extensions from files, where usage passes its own; and the syntax and
// diagram renderers behind Pi's terminal UI. Each refuses when called, except the renderers, which
// quietly do nothing, since pi-usage's menus set them up as they load.
const REFUSED = inPackages([
  '@silvia-odwyer/photon-node',
  'jiti',
  'openai',
  '@anthropic-ai/sdk',
  '@google/genai',
  'google-auth-library',
  String.raw`@aws-sdk/[^\/]+`,
  String.raw`@mistralai/[^\/]+`,
]);

const INERT = inPackages(['highlight.js', 'lovely-mermaid', 'grok-mermaid']);

const STAND_INS = {
  refused: `function refuse() { throw new Error("visor doesn't run this."); }
const standIn = new Proxy({}, { get: (_, key) => (key === '__esModule' || key === 'then' ? undefined : refuse) });`,
  inert: `const standIn = new Proxy(function () {}, {
  get: (_, key) => (key === '__esModule' || key === 'then' ? undefined : standIn),
  apply: () => standIn,
  construct: () => standIn,
});`,
};

// oxlint-disable-next-line visor/comments -- Bun AOT links stand-ins strictly; export * needs a load
// Bun's AOT compile links each module on its own, so a named import of a stand-in fails unless the
// stand-in declares that name. Only loading the real file in the build lists the names its
// `export *` brings in; none of its code reaches the bundle. Bun's `require` returns the
// "module.exports" export.
const standInModule = async (kind: keyof typeof STAND_INS, path: string) => {
  const exported: string[] = await import(path).then(Object.keys);
  const names = exported.filter((name) => name !== 'default' && name !== 'module.exports');

  return [
    STAND_INS[kind],
    ...names.map((name, index) => `const export${index} = standIn[${JSON.stringify(name)}];`),
    `export { ${[
      'standIn as default',
      'standIn as "module.exports"',
      ...names.map((name, index) => `export${index} as ${JSON.stringify(name)}`),
    ].join(', ')} };`,
  ].join('\n');
};

const standIns: Bun.BunPlugin = {
  name: 'stand-ins',
  setup(build) {
    for (const [filter, kind] of [
      [REFUSED, 'refused'],
      [INERT, 'inert'],
    ] as const) {
      build.onLoad({ filter }, async ({ path }) => ({
        loader: 'js',
        contents: await standInModule(kind, path),
      }));
    }
  },
};

// Without `compile`, Bun resolves `with { type: 'file' }` imports against the working directory.
const besideBundle = (outdir: string): Bun.BunPlugin => ({
  name: 'beside-bundle',
  setup(build) {
    build.onLoad({ filter: /\.(?:dylib|so|dll|wasm|scm)$/ }, async ({ path }) => {
      const bytes = await Bun.file(path).bytes();
      const extension = extname(path);
      const name = `${basename(path, extension)}-${Bun.hash(bytes).toString(36)}${extension}`;

      await Bun.write(join(outdir, name), bytes);

      return {
        loader: 'js',
        contents: `export default Bun.fileURLToPath(new URL(${JSON.stringify(`./${name}`)}, import.meta.url));`,
      };
    });
  },
});

const embedBundledSkills: Bun.BunPlugin = {
  name: 'embed-bundled-skills',
  setup(build) {
    const target = realpathSync(
      resolve(root, 'packages/cli-shared/src/features/skills/bundled.ts'),
    );

    build.onLoad({ filter: /features\/skills\/bundled\.ts$/ }, ({ path }) => {
      if (realpathSync(path) !== target) return undefined;

      return {
        loader: 'js',
        contents: `const SKILLS = ${JSON.stringify(readRepositorySkills())};\nexport const loadBundledSkills = () => SKILLS;\n`,
      };
    });
  },
};

// For the desktop app, which runs it on its own Bun rather than ship a second one inside a compiled
// visor. Bun has no ESM bytecode without `compile`, so each start parses the bundle.
const cliBundleOptions = (entrypoint: string, outdir: string): Bun.BuildConfig => ({
  ...sharedOptions(entrypoint),
  outdir,
  naming: { entry: 'visor.js' },
  plugins: [embedBundledSkills, otherPlatforms, standIns, besideBundle(outdir)],
});

const root = resolve(import.meta.dir, '../../..');

type Preflight = { folders: string[]; cwd: string };

type CliTarget = { entrypoint: string; outfile: string; preflight: Preflight[] };

const absoluteFile = (name: string, path: string) => {
  if (!isAbsolute(path)) throw new Error(`${name} has to be an absolute path, and ${path} isn't.`);

  return path;
};

export const cliTarget = (env: NodeJS.ProcessEnv, outArgument?: string): CliTarget => {
  const checkout = resolve(root, 'apps/cli/dist/visor');

  const named = outArgument
    ? resolve(outArgument)
    : env.VISOR_CLI_OUT && absoluteFile('VISOR_CLI_OUT', env.VISOR_CLI_OUT);

  const outfile = named || checkout;

  if (env.VISOR_CLI_ENTRY) {
    const entrypoint = absoluteFile('VISOR_CLI_ENTRY', env.VISOR_CLI_ENTRY);

    // Written over this checkout's own visor, it would pass for this checkout's build.
    if (!named || outfile === checkout) {
      throw new Error(
        `VISOR_CLI_ENTRY needs VISOR_CLI_OUT, an absolute path other than ${checkout}.`,
      );
    }

    const own = dirname(entrypoint);

    return {
      entrypoint,
      outfile,
      preflight: [
        { folders: ['packages/cli-shared/src'], cwd: root },
        { folders: [own], cwd: own },
      ],
    };
  }

  return {
    entrypoint: resolve(root, 'apps/cli/src/index.ts'),
    outfile,
    preflight: [{ folders: ['packages/cli-shared/src', 'apps/cli/src'], cwd: root }],
  };
};

const checkBuild = (result: Bun.BuildOutput, { aot = false } = {}) => {
  const diagnostics = aot
    ? result.logs.filter((diagnostic) => !isAotAdvisory(diagnostic))
    : result.logs;

  for (const diagnostic of diagnostics) console.error(diagnostic);

  if (!result.success || diagnostics.length > 0) {
    throw new Error('Build failed: compiler diagnostics must be fixed.');
  }

  const duplicates = duplicatePackages(bundledInputs(result));

  if (duplicates.length > 0) {
    throw new Error(
      `Build failed: it carries more than one copy of ${duplicates
        .map(({ name, folders: directories }) => `${name} (${directories.join(', ')})`)
        .join('; ')}. A visor outside this repository has to use this checkout's copies.`,
    );
  }
};

/**
 * Compiles the visor whose entry is `entrypoint` into the standalone binary `outfile`. It compiles
 * beside it first and moves it there only once it passes, so a failed build leaves the visor that
 * was there, which Visor may be running, as it was.
 */
export const buildCli = async ({
  entrypoint,
  outfile,
}: {
  entrypoint: string;
  outfile: string;
}) => {
  const building = join(dirname(outfile), `.building-${process.pid}-${basename(outfile)}`);

  try {
    checkBuild(await Bun.build(cliBuildOptions(entrypoint, building)), { aot: true });
    await rename(building, outfile);
  } finally {
    await rm(building, { force: true });
  }
};

// Bun's minifier can't keep names (oven-sh/bun#12304), and errors, React and the bundled libraries
// read class and function names at runtime.
const NAMES = { function: true, class: true };

const minifyScript = async (path: string) => {
  const result = await minify(path, await Bun.file(path).text(), {
    module: true,
    compress: { target: 'esnext', keepNames: NAMES },
    mangle: { toplevel: true, keepNames: NAMES },
    codegen: { removeWhitespace: true },
    sourcemap: false,
  });

  if (result.errors.length > 0) {
    throw new Error(
      `Build failed: minifying ${basename(path)}: ${result.errors.map(({ message }) => message).join('; ')}`,
    );
  }

  await Bun.write(path, result.code);
};

export const bundleCli = async ({ entrypoint, outdir }: { entrypoint: string; outdir: string }) => {
  const result = await Bun.build(cliBundleOptions(entrypoint, outdir));

  checkBuild(result);
  await Promise.all(
    result.outputs
      .filter(({ path }) => extname(path) === '.js')
      .map(({ path }) => minifyScript(path)),
  );
};

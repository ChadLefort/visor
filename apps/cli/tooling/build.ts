import { readFileSync, realpathSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';

import { PRODUCTION_DEFINE } from '@visor/shared/build/production-build';
import { readSkillDirectory } from '@visor/shared/skills/managed-skills.node';
import { minify } from 'rolldown/utils';
import { z } from 'zod';

import { checkCompiler } from './compiler';

const ProcessReportSchema = z.object({
  header: z.object({ glibcVersionRuntime: z.optional(z.unknown()) }),
});

export const nativeDefines = (
  platform: NodeJS.Platform,
  report: unknown,
): Record<string, string> => {
  if (platform !== 'linux') return {};

  const parsed = ProcessReportSchema.safeParse(report);

  if (!parsed.success) {
    throw new Error('Cannot determine the build host libc from its process report.');
  }

  const glibc = parsed.data.header.glibcVersionRuntime;

  // A standalone executable must embed its host libc, not select a foreign package at runtime.
  return { 'process.env.OPENTUI_LIBC': JSON.stringify(glibc ? 'glibc' : 'musl') };
};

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

export const cliBuildOptions = (entrypoint: string, outfile: string): Bun.BuildConfig => ({
  ...sharedOptions(entrypoint),
  plugins: [embedBundledSkills, standIns],
  compile: { outfile },
  minify: { whitespace: true, syntax: true },
  // Precompiled bytecode spares each start parsing the whole bundle, most of visor's startup.
  bytecode: true,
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

// What visor never runs, stood in for so the bundle doesn't carry it: Pi's image tools' photon,
// which would also bake in the build machine's path; the model providers' SDKs, which only a chat
// streams; jiti, which loads extensions from files, where usage passes its own; and the syntax and
// diagram renderers behind Pi's terminal UI. Each refuses when called, except the renderers, which
// quietly do nothing, since pi-usage's menus set them up as they load.
const REFUSED = [
  /^@silvia-odwyer\/photon-node$/,
  /^jiti(\/|$)/,
  /^openai(\/|$)/,
  /^@anthropic-ai\/sdk(\/|$)/,
  /^@google\/genai(\/|$)/,
  /^google-auth-library(\/|$)/,
  /^@aws-sdk\//,
  /^@mistralai\//,
];

const INERT = [/^highlight\.js(\/|$)/, /^lovely-mermaid(\/|$)/, /^grok-mermaid(\/|$)/];

const refusing = `const refuse = () => { throw new Error("visor doesn't run this."); };
module.exports = new Proxy({}, { get: (_, key) => (key === '__esModule' || key === 'then' ? undefined : refuse) });`;

const inert = `const inert = new Proxy(function () {}, {
  get: (_, key) => (key === '__esModule' || key === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert,
});
module.exports = inert;`;

const standIns: Bun.BunPlugin = {
  name: 'stand-ins',
  setup(build) {
    for (const [patterns, namespace] of [
      [REFUSED, 'refused'],
      [INERT, 'inert'],
    ] as const) {
      for (const filter of patterns) {
        build.onResolve({ filter }, ({ path }) => ({ path, namespace }));
      }
    }

    build.onLoad({ filter: /.*/, namespace: 'refused' }, () => ({
      loader: 'js',
      contents: refusing,
    }));
    build.onLoad({ filter: /.*/, namespace: 'inert' }, () => ({ loader: 'js', contents: inert }));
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

const ReleaseSkillsSchema = z.object({ skills: z.array(z.string()) });

const embedBundledSkills: Bun.BunPlugin = {
  name: 'embed-bundled-skills',
  setup(build) {
    const target = realpathSync(
      resolve(root, 'packages/cli-shared/src/features/skills/bundled.ts'),
    );

    build.onLoad({ filter: /features\/skills\/bundled\.ts$/ }, ({ path }) => {
      if (realpathSync(path) !== target) return undefined;

      const desktop = resolve(root, 'apps/app/desktop');

      const release = ReleaseSkillsSchema.parse(
        JSON.parse(readFileSync(join(desktop, 'release.json'), 'utf8')),
      );

      const skills = readSkillDirectory(join(desktop, 'skills'), release.skills, 'visor');

      return {
        loader: 'js',
        contents: `const SKILLS = ${JSON.stringify(skills)};\nexport const loadBundledSkills = () => SKILLS;\n`,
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

// Packages whose module state visor's code and an entry's own have to share, so a second copy of one
// breaks the TUI: React's hooks dispatcher, OpenTUI React's app context (the renderer and key
// handler), OpenTUI's renderables, which it recognizes by class, and TanStack Query's client
// context. A second Zustand or reconciler alone shares nothing that breaks, and a second copy of
// what they import is caught here as that package.
const SHARED_ONCE = new Set(['react', '@opentui/core', '@opentui/react', '@tanstack/react-query']);

export const duplicatePackages = (inputs: readonly string[]) => {
  const directories = new Map<string, Set<string>>();

  for (const input of inputs) {
    const match = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(input);
    const [, directory, name] = match ?? [];

    if (!directory || !name || !SHARED_ONCE.has(name)) continue;

    directories.set(name, (directories.get(name) ?? new Set()).add(directory));
  }

  return [...directories]
    .filter(([, copies]) => copies.size > 1)
    .map(([name, copies]) => ({ name, folders: [...copies].sort() }));
};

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

export const bundledInputs = (result: Pick<Bun.BuildOutput, 'metafile'>) => {
  if (!result.metafile) throw new Error('Build failed: Bun returned no metafile to check.');

  return Object.keys(result.metafile.inputs);
};

const checkBuild = (result: Bun.BuildOutput) => {
  for (const diagnostic of result.logs) console.error(diagnostic);

  if (!result.success || result.logs.length > 0) {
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
    checkBuild(await Bun.build(cliBuildOptions(entrypoint, building)));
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

if (import.meta.main) {
  const args = process.argv.slice(2);
  const bundle = args[0] === '--bundle';
  const [out, ...rest] = bundle ? args.slice(1) : args;

  if (rest.length || (bundle && !out)) {
    throw new Error('Usage: build.ts [outfile], or build.ts --bundle <outdir>');
  }

  const target = cliTarget(process.env, out);

  for (const { folders: directories, cwd } of target.preflight) {
    await checkCompiler(directories, cwd);
  }

  if (bundle) await bundleCli({ entrypoint: target.entrypoint, outdir: target.outfile });
  else await buildCli(target);
}

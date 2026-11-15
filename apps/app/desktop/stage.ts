import { rmSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import { bundleLayout, DESKTOP_RUNTIME, desktopPlatform } from '@visor/shared/desktop-runtime';
import { isMissing } from '@visor/shared/fs-errors';

import { FRAME_APP } from '@/server/frame/page-root';

import { stageAgentDesktop } from './agent-desktop';
import { signingFromEnvironment, signMacApp } from './app-signing';
import { BUILD_COMMIT_VARIABLE, readBuildCommit, recordedBuildVersion } from './build-version';
import { firstLoadOverages } from './first-load-budget';
import { createDesktopIcon, createLinuxIcon } from './icon';
import { SYSTEM_PATH } from './identity';
import { bundleManagedClis } from './managed-clis';
import { copyProductionDependencies, linkDependencies } from './package-assets';
import { materializeReleaseArchive } from './release-archive';
import { inspectResources } from './resources';
import {
  describeRuntime,
  recordedRuntime,
  recordRuntime,
  sha256,
  verifyRuntimeBytes,
} from './runtime-integrity';
import { hutchHome, stageCache } from './stage-cache';
import { ARTIFACTS, STAGE, STAGED } from './stage-layout';
import {
  APP,
  OPTIONAL_RUNTIME_IMPORTS,
  RUNTIME_ENTRIES,
  runtimePackages,
  stageInputs,
  writeStageManifest,
} from './stage-manifest';
import { stripRouteSourcePaths } from './start-manifest';

// The build below swaps this process's environment for an isolated one, so what it needs from the
// caller's is read here first.
const callerEnv = { ...process.env };
const signing = signingFromEnvironment(callerEnv);
const temporary = tmpdir();

const platform = desktopPlatform();
const layout = bundleLayout(platform);
const mac = platform === 'macos-arm64';

const into = process.argv[2];

if (into !== undefined && (!isAbsolute(into) || (await readdir(into)).length))
  throw new Error('The stage takes an empty folder, by absolute path.');

// The app's folder and the repository around it, whose installed node_modules the stage links.
const source = await realpath(resolve(import.meta.dir, '..'));
const repository = await realpath(resolve(source, '../..'));
const artifact = await realpath(into ?? (await mkdtemp(join(temporary, 'visor-desktop-stage-'))));
let staged = false;

process.on('exit', () => {
  if (!staged) rmSync(artifact, { recursive: true, force: true });
});

// A copy of the repository's workspace, with the app it builds at the same path inside it.
const workspace = join(artifact, 'project');
const project = join(workspace, APP);
const home = join(artifact, 'home');
const output = join(project, STAGE);
const cache = stageCache;

process.umask(0o077);
await Promise.all([
  mkdir(project, { recursive: true }),
  mkdir(home),
  mkdir(cache, { recursive: true }),
]);

const bun = await realpath(process.execPath);
const runtimeBytes = await Bun.file(bun).bytes();
const runtime = describeRuntime(runtimeBytes);

await bundleManagedClis(repository, output, {
  PATH: SYSTEM_PATH,
  HOME: callerEnv.HOME,
  TMPDIR: temporary,
});

const originalEntry = join(source, 'dist/server/server.js');

const fingerprint = async () => {
  try {
    return sha256(await Bun.file(originalEntry).bytes());
  } catch (error) {
    if (isMissing(error)) return null;

    throw error;
  }
};

const before = await fingerprint();
// Read from the repository itself: the copy the build runs in has no git.
const commit = await readBuildCommit(repository, callerEnv.HOME);

for (const name of await stageInputs(repository)) {
  await cp(join(repository, name), join(workspace, name), { recursive: true });
}

await linkDependencies(repository, workspace);

const env = {
  HOME: home,
  USERPROFILE: home,
  HUTCH_HOME: hutchHome,
  XDG_CACHE_HOME: join(cache, 'xdg'),
  PATH: SYSTEM_PATH,
  TMPDIR: temporary,
  LANG: 'en_US.UTF-8',
  TZ: 'UTC',
  NO_COLOR: '1',
  [BUILD_COMMIT_VARIABLE]: commit,
};

for (const key of Object.keys(process.env)) delete process.env[key];

Object.assign(process.env, env);
process.chdir(project);

const run = async (args: string[]) => {
  const child = Bun.spawn([bun, '--no-env-file', ...args], {
    cwd: project,
    env,
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if ((await child.exited) !== 0) throw new Error(`Staging command failed: ${args[0]}`);
};

const { build, createBuilder } = await import('vite');

const builder = await createBuilder({
  root: project,
  configFile: join(project, 'vite.config.ts'),
  configLoader: 'native',
  logLevel: 'warn',
  plugins: [
    {
      name: 'visor-desktop-portable-manifest',
      enforce: 'post',
      transform(code, id) {
        if (id.replace(/^\0/, '') === 'tanstack-start-manifest:v')
          return stripRouteSourcePaths(code);
      },
    },
    {
      name: 'visor-desktop-client-boundary',
      applyToEnvironment: (environment) => environment.config.consumer === 'client',
      generateBundle(_options, bundle) {
        const forbidden = Object.values(bundle)
          .filter((item) => item.type === 'chunk')
          .flatMap((chunk) => Object.keys(chunk.modules))
          .filter((id) =>
            /\/src\/server\/|\/src\/lib\/[^/]+\.server\.|\/@earendil-works\/pi-coding-agent\//.test(
              id,
            ),
          );

        if (forbidden.length)
          throw new Error('Private application code entered the desktop client.');
      },
    },
    {
      name: 'visor-desktop-first-load-budget',
      enforce: 'post',
      applyToEnvironment: (environment) => environment.config.consumer === 'client',
      // Once written, so the code is what each page downloads.
      writeBundle(_options, bundle) {
        const overages = firstLoadOverages(
          Object.values(bundle).flatMap((item) =>
            item.type === 'chunk' ? [{ ...item, bytes: Buffer.byteLength(item.code) }] : [],
          ),
        );

        if (overages.length) throw new Error(overages.join('\n'));
      },
    },
  ],
  environments: {
    client: {
      build: { outDir: join(project, STAGED.client), sourcemap: false, emptyOutDir: true },
    },
    ssr: {
      build: {
        outDir: join(project, STAGED.server),
        sourcemap: false,
        minify: true,
        emptyOutDir: true,
      },
    },
  },
});

for (const environment of Object.values(builder.environments)) {
  const target = isAbsolute(environment.config.build.outDir)
    ? environment.config.build.outDir
    : resolve(project, environment.config.build.outDir);

  if (!target.startsWith(`${output}/`))
    throw new Error('Build output escaped the temporary staging project.');
}

await builder.buildApp();

const clientResources = await inspectResources(join(project, STAGED.client));

const oversized = clientResources.find((file) => file.path.endsWith('.js') && file.bytes > 500_000);

if (oversized)
  throw new Error(
    `${oversized.path} is ${oversized.bytes} bytes, over the default 500 kB bundle budget.`,
  );

// The wall frame's page ships beside the client, built here from the same source so it's never stale.
await build({
  root: join(workspace, FRAME_APP),
  configFile: join(workspace, FRAME_APP, 'vite.config.ts'),
  configLoader: 'native',
  mode: 'production',
  logLevel: 'warn',
  build: { outDir: join(project, STAGED.frame), emptyOutDir: true },
});

await mkdir(join(project, STAGED.licenses), { recursive: true });

const fonts = join(workspace, 'packages/ui/src/assets/fonts');

// Each font sits beside its licence, so a new font brings its own.
for (const name of (await readdir(fonts)).filter((file) => file.endsWith('.txt'))) {
  await cp(join(fonts, name), join(project, STAGED.licenses, name));
}

await cp(
  join(repository, 'node_modules/electrobun/LICENSE'),
  join(project, STAGED.licenses, 'Electrobun-MIT.txt'),
);

// The device hub ships whole in node_modules, which keeps its notices; these make them easy to find.
for (const [from, name] of [
  ['LICENSE', 'ExpoDeviceHub-MIT.txt'],
  ['vendor/serve-sim/LICENSE', 'ServeSim-Apache-2.0.txt'],
  ['vendor/serve-sim/NOTICE', 'ServeSim-NOTICE.txt'],
  ['vendor/serve-emu/LICENSE', 'ServeEmu-Apache-2.0.txt'],
]) {
  await cp(
    join(repository, 'node_modules/expo-device-hub', from),
    join(project, STAGED.licenses, name),
  );
}

// Pi and Pi Durable's packages are MIT but ship without the license text, so the app carries it.
await cp(
  join(project, 'desktop/licenses/Pi-MIT.txt'),
  join(project, STAGED.licenses, 'Pi-MIT.txt'),
);

const runtimeRoots = await runtimePackages(repository, platform);
const productionPackages = await copyProductionDependencies(repository, output, runtimeRoots);

await mkdir(join(project, STAGED.bin), { recursive: true });

if (mac) {
  await stageAgentDesktop(output);
  await cp(
    join(project, 'desktop/licenses/AgentDesktop-Apache-2.0.txt'),
    join(project, STAGED.licenses, 'AgentDesktop-Apache-2.0.txt'),
  );
}

const shipped = new Set(
  productionPackages
    .filter((path) => path.split('node_modules/').length === 2)
    .map((path) => path.slice('node_modules/'.length)),
);

const serverOutput = join(project, STAGED.server);
const ssrOutput = join(output, 'server-ssr');

await rename(serverOutput, ssrOutput);

const backendBuild = await Bun.build({
  entrypoints: RUNTIME_ENTRIES.map(({ source }) =>
    join(source.startsWith('server-ssr/') ? output : project, source),
  ),
  outdir: serverOutput,
  target: 'bun',
  splitting: true,
  // Drops Bun's comments naming each bundled module's source path; names stay readable.
  minify: { whitespace: true },
  naming: {
    entry: '[name].js',
    chunk: 'chunks/[name]-[hash].js',
    asset: 'assets/[name]-[hash].[ext]',
  },
  // Only the declared roots stay outside: they load files beside their JavaScript, or the host
  // loads them. Anything else the app imports is bundled, even where a root ships its own copy.
  external: runtimeRoots,
});

if (!backendBuild.success) {
  throw new Error('Shared backend bundle failed.');
}

await rm(ssrOutput, { recursive: true, force: true });

for (const entry of RUNTIME_ENTRIES) {
  const destination = join(output, entry.output);

  if (join(serverOutput, entry.generated) !== destination)
    await rename(join(serverOutput, entry.generated), destination);
}

const scanner = new Bun.Transpiler({ loader: 'js' });

const assertShipped = async (directory: string, what: string) => {
  for (const file of await inspectResources(directory)) {
    if (!file.path.endsWith('.js')) continue;

    for (const imported of scanner.scanImports(await Bun.file(join(directory, file.path)).text())) {
      const name = imported.path
        .split('/')
        .slice(0, imported.path.startsWith('@') ? 2 : 1)
        .join('/');

      if (
        /^[./]/.test(imported.path) ||
        isBuiltin(imported.path) ||
        imported.path === 'bun' ||
        imported.path.startsWith('bun:') ||
        shipped.has(name) ||
        OPTIONAL_RUNTIME_IMPORTS.has(name)
      )
        continue;

      throw new Error(`${what} imports ${name}, which is neither bundled nor shipped.`);
    }
  }
};

await assertShipped(serverOutput, 'The backend');

await Bun.write(join(project, STAGED.packageJson), '{"private":true,"type":"module"}\n');
await mkdir(join(project, STAGED.runtime), { recursive: true });
await writeFile(join(project, STAGED.runtime, 'bun'), runtimeBytes, { mode: 0o755 });
await recordRuntime(join(project, STAGED.runtime), runtime);
await (mac ? createDesktopIcon(project) : createLinuxIcon(project));

const bootstrap = join(repository, 'node_modules/electrobun/bin/electrobun.cjs');

await run([bootstrap, 'build', '--env=stable']);
await run(['--check', '--tsconfig-override', 'desktop/tsconfig.json']);
await run(['desktop/verify-sdk.ts']);

const archive = join(project, ARTIFACTS, layout.archive);
const app = await materializeReleaseArchive(archive, artifact, env, layout.bundle);
const binaries = join(app, layout.binaries);

await assertShipped(join(app, layout.resources, 'app/bun'), "The window's code");

if (mac) await signMacApp(app, { identity: signing });

verifyRuntimeBytes(await Bun.file(join(binaries, 'bun')).bytes(), runtime);

if (!Bun.deepEquals(await recordedRuntime(join(app, layout.resources)), runtime))
  throw new Error("The app's build.json doesn't record the Bun it ships.");

// The native build gets the commit through its environment; a build that lost it on the way would
// say no-commit in the About window and the log.
if ((await recordedBuildVersion(join(app, layout.resources)))?.commit !== commit)
  throw new Error("The app's build.json doesn't record the commit it was built from.");

const files = await inspectResources(app, [repository, workspace]);

// CEF on Linux is libcef.so; on macOS a library by that name is something else.
const unexpected = mac
  ? /(?:\/Electron\.app\/|\/libcef\.|\.map$)/i
  : /(?:\/Electron\.app\/|\.map$)/i;

if (files.some((file) => unexpected.test(file.path)))
  throw new Error('Unexpected browser runtime or source map in application.');

if (!files.some((file) => /client\/assets\/.*\.woff2$/.test(file.path)))
  throw new Error('Bundled fonts missing.');

if (!files.some((file) => /client\/assets\/worker-[^/]+\.js$/.test(file.path)))
  throw new Error('Production diff worker missing.');

if (!files.some((file) => file.path === `${layout.app}/${DESKTOP_RUNTIME.ssr}`))
  throw new Error('Production SSR entry missing.');

if (!files.some((file) => /node-worker\.js$/.test(file.path)))
  throw new Error('Production image worker missing.');

if (!files.some((file) => /photon_rs_bg\.wasm$/.test(file.path)))
  throw new Error('Production image WASM missing.');

if ((await fingerprint()) !== before)
  throw new Error('Source production entry changed during staging.');

await writeStageManifest(artifact, { files });
staged = true;
console.log(app);

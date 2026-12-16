import { rmSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';

import { describeBuild } from '@visor/shared/build/build-version';
import {
  bundleLayout,
  DESKTOP_RUNTIME,
  desktopPlatform,
} from '@visor/shared/build/desktop-runtime';
import { PRODUCTION_DEFINE, REACT_DEVELOPMENT } from '@visor/shared/build/production-build';
import { isMissing } from '@visor/shared/fs-errors';
import * as z from 'zod/mini';

import { sentryRelease } from '~/server/error-reports/status';
import { FRAME_APP } from '~/server/frame/page-root';

import { BACKEND_AOT_WORKERS, compileBackendAot } from '../src/build/backend-aot';
import { externalizeServerPackages } from '../src/build/server-externals';
import { stageAgentDesktop } from './agent-desktop';
import { signingFromEnvironment, signMacApp } from './app-signing';
import { BUILD_COMMIT_VARIABLE, readBuildCommit, recordedBuildVersion } from './build-version';
import { firstLoadBudget } from './first-load-budget';
import { createDesktopIcon, createLinuxIcon } from './icon';
import { SYSTEM_PATH } from './identity';
import { bundleManagedClis } from './managed-clis';
import { linkDependencies, packageOf, stageNodeModules } from './package-assets';
import { materializeReleaseArchive } from './release-archive';
import { inspectResources } from './resources';
import {
  describeRuntime,
  recordedRuntime,
  recordRuntime,
  sha256,
  verifyRuntimeBytes,
} from './runtime-integrity';
import { removeSourceMaps, uploadSourceMaps } from './sentry-upload';
import { hutchHome, stageCache } from './stage-cache';
import { ARTIFACTS, STAGE, STAGED } from './stage-layout';
import {
  APP,
  HOST_PACKAGES,
  LANGUAGE_SERVER,
  OPTIONAL_RUNTIME_IMPORTS,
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

if (into !== undefined && (!isAbsolute(into) || (await readdir(into)).length)) {
  throw new Error('The stage takes an empty directory, by absolute path.');
}

const source = await realpath(resolve(import.meta.dir, '..'));
const repository = await realpath(resolve(source, '../..'));
const artifact = await realpath(into ?? (await mkdtemp(join(temporary, 'visor-desktop-stage-'))));
let staged = false;

process.on('exit', () => {
  if (!staged) rmSync(artifact, { recursive: true, force: true });
});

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

await bundleManagedClis(
  repository,
  output,
  {
    PATH: SYSTEM_PATH,
    HOME: callerEnv.HOME,
    TMPDIR: temporary,
  },
  platform,
);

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

const runtimeRoots = await runtimePackages(repository);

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
        if (id.replace(/^\0/, '') === 'tanstack-start-manifest:v') {
          return stripRouteSourcePaths(code);
        }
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
            /\/src\/server\/|\/src\/lib\/.*\.server\.|\/@earendil-works\/pi-coding-agent\//.test(
              id,
            ),
          );

        if (forbidden.length) {
          throw new Error('Private application code entered the desktop client.');
        }
      },
    },
    externalizeServerPackages(HOST_PACKAGES, 'visor-desktop-host-packages'),
    firstLoadBudget(),
  ],
  environments: {
    client: {
      // Hidden: written for Sentry, with no link to them in the scripts, and gone before packaging.
      build: { outDir: join(project, STAGED.client), sourcemap: 'hidden', emptyOutDir: true },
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

  if (!target.startsWith(`${output}/`)) {
    throw new Error('Build output escaped the temporary staging project.');
  }
}

await builder.buildApp();

const clientOutput = join(project, STAGED.client);

if (/^[0-9a-f]{7,40}$/.test(commit)) {
  const pkg = z
    .object({ version: z.string() })
    .safeParse(await Bun.file(join(source, 'package.json')).json());

  if (!pkg.success) {
    throw new Error("The app's package.json has no version.");
  }

  await uploadSourceMaps(
    clientOutput,
    sentryRelease(describeBuild({ version: pkg.data.version, commit })),
    {
      env: callerEnv,
    },
  );
} else console.log(`Not uploading source maps to Sentry: ${commit} isn't a clean commit.`);

await removeSourceMaps(clientOutput);

await build({
  root: join(workspace, FRAME_APP),
  configFile: join(workspace, FRAME_APP, 'vite.config.ts'),
  configLoader: 'native',
  mode: 'production',
  logLevel: 'warn',
  build: { outDir: join(project, STAGED.frame), emptyOutDir: true },
});

await mkdir(join(project, STAGED.licenses), { recursive: true });

await cp(
  join(project, 'desktop/licenses/THIRD-PARTY-NOTICES.md'),
  join(project, STAGED.licenses, 'THIRD-PARTY-NOTICES.md'),
);

const serverOutput = join(project, STAGED.server);
const ssrOutput = join(output, 'server-ssr');
const serverScan = join(output, 'server-scan');

await rename(serverOutput, ssrOutput);

const cliBuild = await Bun.build({
  entrypoints: [join(project, 'src/server/local-backend/cli.ts')],
  outdir: serverOutput,
  target: 'bun',
  define: PRODUCTION_DEFINE,
  splitting: false,
  // Drops Bun's comments naming each bundled module's source path; names stay readable.
  minify: { whitespace: true },
  naming: { entry: 'backend-cli.js' },
  external: runtimeRoots,
});

if (!cliBuild.success) {
  throw new Error('Backend CLI bundle failed.');
}

const serverScanBuild = await Bun.build({
  entrypoints: [join(ssrOutput, 'server.js')],
  outdir: serverScan,
  target: 'bun',
  define: PRODUCTION_DEFINE,
  splitting: true,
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

if (!serverScanBuild.success) {
  throw new Error('Shared backend bundle failed.');
}

await stageNodeModules(repository, [serverOutput, serverScan], output, [
  ...HOST_PACKAGES,
  LANGUAGE_SERVER,
]);
await mkdir(join(project, STAGED.bin), { recursive: true });

if (mac) {
  await stageAgentDesktop(output);
}

const scanner = new Bun.Transpiler({ loader: 'js' });

const assertShipped = async (directory: string, what: string) => {
  for (const file of await inspectResources(directory)) {
    if (!file.path.endsWith('.js')) continue;

    const path = join(directory, file.path);

    for (const { path: imported } of scanner.scanImports(await Bun.file(path).text())) {
      const name = packageOf(imported);

      if (name === undefined ? !/^[./]/.test(imported) : OPTIONAL_RUNTIME_IMPORTS.has(name)) {
        continue;
      }

      try {
        Bun.resolveSync(imported, dirname(path));
      } catch {
        throw new Error(`${what} imports ${imported}, which isn't shipped.`);
      }
    }
  }
};

await assertShipped(serverOutput, 'The backend CLI');
await assertShipped(serverScan, 'The backend');

for (const directory of [serverOutput, serverScan]) {
  for (const file of await inspectResources(directory)) {
    if (
      file.path.endsWith('.js') &&
      (await Bun.file(join(directory, file.path)).text()).includes(REACT_DEVELOPMENT)
    ) {
      throw new Error(`${file.path} carries React's development build.`);
    }
  }
}

await mkdir(join(project, STAGED.runtime), { recursive: true });
await compileBackendAot({
  daemonSource: join(project, 'src/server/local-backend/daemon.ts'),
  serverEntry: join(ssrOutput, 'server.js'),
  outfile: join(project, STAGED.runtime, DESKTOP_RUNTIME.helpers.backend),
  workers: BACKEND_AOT_WORKERS.map((worker) => join(project, worker)),
});

await rm(ssrOutput, { recursive: true, force: true });
await rm(serverScan, { recursive: true, force: true });

await Bun.write(join(project, STAGED.packageJson), '{"private":true,"type":"module"}\n');
await writeFile(join(project, STAGED.runtime, 'bun'), runtimeBytes, { mode: 0o755 });
await recordRuntime(join(project, STAGED.runtime), runtime);
await (mac ? createDesktopIcon(project) : createLinuxIcon(project));

const bootstrap = join(repository, 'node_modules/electrobun/bin/electrobun.cjs');

await run([bootstrap, 'build', '--env=stable']);
await run(['--check', '--tsconfig-override', 'desktop/tsconfig.json']);

const archive = join(project, ARTIFACTS, layout.archive);
const app = await materializeReleaseArchive(archive, artifact, env, layout.bundle);
const binaries = join(app, layout.binaries);

await assertShipped(join(app, layout.resources, 'app/bun'), "The window's code");

if (mac) await signMacApp(app, { identity: signing });

verifyRuntimeBytes(await Bun.file(join(binaries, 'bun')).bytes(), runtime);

if (!Bun.deepEquals(await recordedRuntime(join(app, layout.resources)), runtime)) {
  throw new Error("The app's build.json doesn't record the Bun it ships.");
}

// The native build gets the commit through its environment; a build that lost it on the way would
// say no-commit in the About window and the log.
if ((await recordedBuildVersion(join(app, layout.resources)))?.commit !== commit) {
  throw new Error("The app's build.json doesn't record the commit it was built from.");
}

const files = await inspectResources(app, [repository, workspace]);

// CEF on Linux is libcef.so; on macOS a library by that name is something else.
const unexpected = mac
  ? /(?:\/Electron\.app\/|\/libcef\.|\.map$)/i
  : /(?:\/Electron\.app\/|\.map$)/i;

if (files.some((file) => unexpected.test(file.path))) {
  throw new Error('Unexpected browser runtime or source map in application.');
}

if (!files.some((file) => /client\/assets\/.*\.woff2$/.test(file.path))) {
  throw new Error('Bundled fonts missing.');
}

if (!files.some((file) => /client\/assets\/worker-[^/]+\.js$/.test(file.path))) {
  throw new Error('Production diff worker missing.');
}

if (!files.some((file) => file.path === layout.backend)) {
  throw new Error('Production backend binary missing.');
}

if (!files.some((file) => file.path.endsWith('pi-images/node-worker.js'))) {
  throw new Error('Production image worker missing.');
}

if (!files.some((file) => file.path.endsWith('pi-images.wasm'))) {
  throw new Error('Production image WASM missing.');
}

if ((await fingerprint()) !== before) {
  throw new Error('Source production entry changed during staging.');
}

process.chdir(artifact);
await rm(workspace, { recursive: true, force: true });

await writeStageManifest(artifact, { files });
staged = true;
console.log(app);

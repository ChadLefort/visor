import { chmod, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { isAotAdvisory } from '@visor/shared/build/production-build';

import { RESOURCE_PACKAGES } from './server-externals';

export const BACKEND_AOT_WORKERS = [
  'src/server/auth/profiles/profile-backup.worker.ts',
  'src/server/storage/measure.worker.ts',
] as const;

type BackendAotOptions = {
  daemonSource: string;
  serverEntry: string;
  outfile: string;
  workers?: string[];
};

const BROWSER_ONLY_PACKAGES = [
  /^@shikijs\/langs(\/|$)/,
  /^@shikijs\/themes(\/|$)/,
  /^@pierre\/trees(\/|$)/,
  /^@pierre\/theme(\/|$)/,
  /^@codemirror\//,
  /^@lezer\//,
  /^@replit\/codemirror-vim/,
  /^ghostty-web(\/|$)/,
  /^@xyflow\//,
];

const BROWSER_ONLY_STUB = `const refuse = () => { throw new Error('Browser-only module is unavailable on the server.'); };
module.exports = new Proxy({}, { get: (_, key) => (key === '__esModule' || key === 'then' ? undefined : refuse) });`;

const browserOnlyStandIns: Bun.BunPlugin = {
  name: 'browser-only-stand-ins',
  setup(build) {
    for (const filter of BROWSER_ONLY_PACKAGES) {
      build.onResolve({ filter }, ({ path }) => ({ path, namespace: 'browser-only' }));
    }

    build.onLoad({ filter: /.*/, namespace: 'browser-only' }, () => ({
      loader: 'js',
      contents: BROWSER_ONLY_STUB,
    }));
  },
};

const entrySource = (daemonSource: string, serverEntry: string) =>
  `import { runDaemonMain } from ${JSON.stringify(daemonSource)};

// graceful-fs (inside external pi-coding-agent/proper-lockfile) patches process.cwd and process.chdir
// at runtime; Bun AOT freezes built-in properties unless compiled code contains an assignment to them.
process.cwd = process.cwd;
process.chdir = process.chdir;

process.umask(0o077);
await runDaemonMain(process.argv.slice(2), {
  compiled: true,
  loadEmbeddedServer: () => import(${JSON.stringify(serverEntry)}),
});
`;

const checkBuild = (result: Bun.BuildOutput, stage: string, { aot = false } = {}) => {
  const problems = aot
    ? result.logs.filter((diagnostic) => !isAotAdvisory(diagnostic))
    : result.logs;

  if (!result.success || problems.some((diagnostic) => diagnostic.level === 'error')) {
    const detail = problems.map((diagnostic) => diagnostic.message).join('\n');

    throw new Error(detail ? `${stage} failed:\n${detail}` : `${stage} failed.`);
  }
};

const bundleBackend = async (sources: string[], bundleDir: string, external: string[]) => {
  const bundled = await Bun.build({
    entrypoints: sources,
    outdir: bundleDir,
    target: 'bun',
    splitting: true,
    minify: { whitespace: true, syntax: true },
    naming: {
      entry: '[name].js',
      chunk: 'chunk-[hash].js',
      asset: 'asset-[hash].[ext]',
    },
    plugins: [browserOnlyStandIns],
    throw: false,
    external,
  });

  checkBuild(bundled, 'Backend AOT bundle');

  return sources.map((source) => join(bundleDir, `${basename(source, extname(source))}.js`));
};

export const compileBackendAot = async ({
  daemonSource,
  serverEntry,
  outfile,
  workers = [],
}: BackendAotOptions) => {
  const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-'));
  const bundleDir = join(work, 'bundle');
  const building = join(dirname(outfile), `.building-${process.pid}-${basename(outfile)}`);
  const external = RESOURCE_PACKAGES.flatMap((name) => [name, `${name}/*`]);

  try {
    const entry = join(work, 'backend.ts');

    await writeFile(entry, entrySource(daemonSource, serverEntry));
    await mkdir(dirname(outfile), { recursive: true });

    const entrypoints = await bundleBackend([entry, ...workers], bundleDir, external);

    const result = await Bun.build({
      entrypoints,
      // oxlint-disable-next-line visor/comments -- BunFS external resolution joins paths relative to root against cwd
      // Flattened chunks under bundleDir resolve external RESOURCE_PACKAGES from cwd even after build dirs are removed.
      root: bundleDir,
      target: 'bun',
      minify: { whitespace: true, syntax: true },
      throw: false,
      external,
      compile: {
        outfile: building,
        aot: true,
        // oxlint-disable-next-line visor/comments -- without its runtime, Bun writes only the program, which just the same build of Bun runs
        // An `.aot` file is only the program, for the app's own Bun to run.
        runtime: extname(outfile) !== '.aot',
        functionSource: false,
        aotAllowCodeFromDisk: true,
        autoloadDotenv: false,
        autoloadBunfig: false,
        autoloadPackageJson: false,
        autoloadTsconfig: false,
      },
    });

    checkBuild(result, 'Backend AOT compile', { aot: true });

    await chmod(building, 0o755);
    await rename(building, outfile);
  } finally {
    await rm(building, { force: true });
    await rm(work, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  const app = resolve(import.meta.dir, '../..');
  const resources = resolve(process.argv[2] ?? join(app, 'dist'));
  const outfile = join(resources, DESKTOP_RUNTIME.daemonBinary);

  await compileBackendAot({
    daemonSource: join(app, 'src/server/local-backend/daemon.ts'),
    serverEntry: join(resources, DESKTOP_RUNTIME.ssr),
    outfile,
    workers: BACKEND_AOT_WORKERS.map((worker) => join(app, worker)),
  });

  const bun = join(dirname(outfile), DESKTOP_RUNTIME.helpers.bun);

  await rm(bun, { force: true });
  await symlink(process.execPath, bun);
}

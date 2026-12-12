import { chmod, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { isAotAdvisory, PRODUCTION_DEFINE } from '@visor/shared/build/production-build';

import { RESOURCE_PACKAGES } from './server-externals';

type BackendAotOptions = {
  daemonSource: string;
  serverEntry: string;
  outfile: string;
};

const entrySource = (daemonSource: string, serverEntry: string) =>
  `import { runDaemonMain } from ${JSON.stringify(daemonSource)};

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

export const compileBackendAot = async ({
  daemonSource,
  serverEntry,
  outfile,
}: BackendAotOptions) => {
  const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-'));
  const bundleDir = join(work, 'bundle');
  const building = join(dirname(outfile), `.building-${process.pid}-${basename(outfile)}`);
  const external = RESOURCE_PACKAGES.flatMap((name) => [name, `${name}/*`]);

  try {
    const entry = join(work, 'backend-aot-entry.ts');

    await writeFile(entry, entrySource(daemonSource, serverEntry));
    await mkdir(dirname(outfile), { recursive: true });

    const bundled = await Bun.build({
      entrypoints: [entry],
      outdir: bundleDir,
      target: 'bun',
      define: PRODUCTION_DEFINE,
      splitting: true,
      minify: { whitespace: true },
      naming: {
        entry: 'backend.js',
        chunk: 'chunk-[hash].js',
        asset: 'asset-[hash].[ext]',
      },
      throw: false,
      external,
    });

    checkBuild(bundled, 'Backend AOT bundle');

    const result = await Bun.build({
      entrypoints: [join(bundleDir, 'backend.js')],
      // oxlint-disable-next-line visor/comments -- BunFS external resolution joins paths relative to root against cwd
      // Flattened chunks under bundleDir resolve external RESOURCE_PACKAGES from cwd even after build dirs are removed.
      root: bundleDir,
      target: 'bun',
      define: PRODUCTION_DEFINE,
      minify: { whitespace: true },
      throw: false,
      external,
      compile: {
        outfile: building,
        aot: true,
        allowCodeFromDisk: true,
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
  });

  const bun = join(dirname(outfile), DESKTOP_RUNTIME.helpers.bun);

  await rm(bun, { force: true });
  await symlink(process.execPath, bun);
}

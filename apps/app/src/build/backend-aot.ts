import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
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

export const compileBackendAot = async ({
  daemonSource,
  serverEntry,
  outfile,
}: BackendAotOptions) => {
  const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-'));
  const building = join(dirname(outfile), `.building-${process.pid}-${basename(outfile)}`);

  try {
    const entry = join(work, 'backend-aot-entry.ts');

    await writeFile(entry, entrySource(daemonSource, serverEntry));
    await mkdir(dirname(outfile), { recursive: true });

    const result = await Bun.build({
      entrypoints: [entry],
      // oxlint-disable-next-line visor/comments -- BunFS external resolution requires /$bunfs/root/ paths
      // Keep every module under /$bunfs/root/ so external RESOURCE_PACKAGES resolve from process.cwd().
      root: '/',
      target: 'bun',
      define: PRODUCTION_DEFINE,
      minify: { whitespace: true },
      throw: false,
      external: RESOURCE_PACKAGES.flatMap((name) => [name, `${name}/*`]),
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

    const problems = result.logs.filter((diagnostic) => !isAotAdvisory(diagnostic));

    if (!result.success || problems.some((diagnostic) => diagnostic.level === 'error')) {
      const detail = problems.map((diagnostic) => diagnostic.message).join('\n');

      throw new Error(
        detail ? `Backend AOT compile failed:\n${detail}` : 'Backend AOT compile failed.',
      );
    }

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

  await compileBackendAot({
    daemonSource: join(app, 'src/server/local-backend/daemon.ts'),
    serverEntry: join(resources, DESKTOP_RUNTIME.ssr),
    outfile: join(resources, DESKTOP_RUNTIME.daemonBinary),
  });
}

import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describeRuntime } from './runtime-integrity';

const layoutReleaseResources = async (root: string) => {
  const resources = join(root, 'Visor.app/Contents/Resources/app');

  const bunDirectory = join(resources, 'bun');

  const home = join(root, 'fixture-home');

  await Promise.all([
    mkdir(join(resources, 'server'), { recursive: true }),
    mkdir(join(resources, 'client/assets'), { recursive: true }),
    mkdir(bunDirectory, { recursive: true }),
    mkdir(home),
  ]);
  await writeFile(join(resources, 'server/server.js'), '// fixture server resource\n');
  await writeFile(join(resources, 'client/assets/fixture.js'), '// fixture asset\n');

  const build = join(resources, '../build.json');
  const runtime = describeRuntime(await readFile(process.execPath));

  await writeFile(build, JSON.stringify({ mainProcess: 'bun', visorRuntime: runtime }));

  return { resources, bunDirectory, home, build, runtime };
};

const buildNativeEntry = (bunDirectory: string) => {
  const main = resolve(import.meta.dir, 'main.ts');

  return Bun.build({
    entrypoints: [main],
    outdir: bunDirectory,
    naming: 'index.js',
    target: 'bun',
    plugins: [
      {
        name: 'injected-native-entry-boundaries',
        setup(build) {
          build.onResolve(
            { filter: /(?:client|electrobun-host|owner-environment|environment-copy|launch)$/ },
            (args) => {
              if (args.importer === main)
                return {
                  path: fileURLToPath(new URL('./startup-entry.fixture.ts', import.meta.url)),
                };
            },
          );
        },
      },
    ],
  });
};

const runNativeEntry = async (root: string, home: string, bunDirectory: string) => {
  const child = Bun.spawn([process.execPath, '--no-env-file', join(bunDirectory, 'index.js')], {
    cwd: root,
    env: { HOME: home, PATH: '/usr/bin:/bin' },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, code };
};

test('the actual bundled native entry uses the release archive resource layout without a GUI', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-native-entry-')));

  try {
    const { resources, bunDirectory, home, build, runtime } = await layoutReleaseResources(root);
    const result = await buildNativeEntry(bunDirectory);

    expect(result.success).toBe(true);
    expect(result.logs).toEqual([]);

    const { stdout, stderr, code } = await runNativeEntry(root, home, bunDirectory);

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      resourcesPath: resources,
      root: join(home, '.config/visor'),
      daemonPath: join(resources, 'server/shared-backend.js'),
    });

    // A Bun other than the one the build recorded never gets as far as starting the client.
    await writeFile(
      build,
      JSON.stringify({ visorRuntime: { ...runtime, sha256: 'f'.repeat(64) } }),
    );

    const refused = await runNativeEntry(root, home, bunDirectory);

    expect(refused.code).toBe(1);
    expect(refused.stdout).toBe('');
    expect(refused.stderr).toContain('Bun executable differs from the one Visor was built with.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

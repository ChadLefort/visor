import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { compileBackendAot } from './backend-aot';

const REPOSITORY = resolve(import.meta.dir, '../../../..');

test('compiled backend resolves external packages from resourcesPath after its build directory is gone', async () => {
  const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-test-'));
  const source = join(work, 'source');
  const out = join(work, 'out');
  const outfile = join(out, 'compiled-backend');

  try {
    await mkdir(source, { recursive: true });
    await mkdir(out, { recursive: true });

    const daemonSource = join(source, 'daemon.ts');
    const serverEntry = join(source, 'server.js');

    await writeFile(
      serverEntry,
      `import * as sqlite from '@earendil-works/pi-durable/storage/sqlite';
export const schemaVersion = sqlite.CURRENT_SQLITE_SCHEMA_VERSION;
`,
    );

    await writeFile(
      daemonSource,
      `export const runDaemonMain = async (args: string[], runtime: { loadEmbeddedServer?: () => Promise<unknown> }) => {
  process.chdir(args[0]!);
  const loaded = (await runtime.loadEmbeddedServer?.()) as { schemaVersion: number };
  console.log(JSON.stringify({ schemaVersion: loaded.schemaVersion }));
};
`,
    );

    await compileBackendAot({ daemonSource, serverEntry, outfile });
    await rm(source, { recursive: true, force: true });

    const child = Bun.spawn([outfile, REPOSITORY], {
      cwd: tmpdir(),
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(JSON.parse(stdout).schemaVersion).toBeGreaterThan(0);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

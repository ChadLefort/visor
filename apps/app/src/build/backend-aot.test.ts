import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { daemonArguments } from '@visor/shared/build/desktop-runtime';

import { BACKEND_AOT_WORKERS, compileBackendAot } from './backend-aot';

const APP = resolve(import.meta.dir, '../..');
const REPOSITORY = resolve(APP, '../..');

const FORMS = [
  ['an executable', 'compiled-backend'],
  ['a program Bun runs', 'compiled-backend.aot'],
] as const;

const commandFor = (outfile: string) => {
  const bunArgs = daemonArguments(outfile);

  return bunArgs ? [process.execPath, ...bunArgs] : [outfile];
};

test.each(FORMS)(
  'compiled backend, as %s, resolves external packages from resourcesPath after its build directory is gone',
  async (_form, name) => {
    const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-test-'));
    const source = join(work, 'source');
    const out = join(work, 'out');
    const outfile = join(out, name);

    try {
      await mkdir(source, { recursive: true });
      await mkdir(out, { recursive: true });

      const daemonSource = join(source, 'daemon.ts');
      const serverEntry = join(source, 'server.js');

      await writeFile(
        serverEntry,
        `import * as sqlite from '@earendil-works/pi-durable/storage/sqlite';
export const schemaVersion = sqlite.CURRENT_SQLITE_SCHEMA_VERSION;
export const lazyExternals = async () => {
  const [{ estimateTokens }, { createClaudeCodeProvider }] = await Promise.all([
    import('@earendil-works/pi-coding-agent'),
    import('@earendil-works/pi-claude-code/src/provider.ts'),
  ]);

  return {
    hasEstimate: typeof estimateTokens === 'function',
    providerId: createClaudeCodeProvider().id,
  };
};
`,
      );

      await writeFile(
        daemonSource,
        `export const runDaemonMain = async (args: string[], runtime: { loadEmbeddedServer?: () => Promise<unknown> }) => {
  process.chdir(args[0]!);
  const loaded = (await runtime.loadEmbeddedServer?.()) as {
    schemaVersion: number;
    lazyExternals: () => Promise<{ hasEstimate: boolean; providerId: string }>;
  };
  console.log(JSON.stringify({ schemaVersion: loaded.schemaVersion, ...(await loaded.lazyExternals()) }));
};
`,
      );

      await compileBackendAot({ daemonSource, serverEntry, outfile });
      await rm(source, { recursive: true, force: true });

      const child = Bun.spawn([...commandFor(outfile), REPOSITORY], {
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
      expect(JSON.parse(stdout)).toEqual({
        schemaVersion: expect.any(Number),
        hasEstimate: true,
        providerId: 'claude-code',
      });
      expect(JSON.parse(stdout).schemaVersion).toBeGreaterThan(0);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  },
);

test('compiled backend highlights code, as the server does for code views', async () => {
  const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-highlights-'));
  const source = join(work, 'source');
  const outfile = join(work, 'out/compiled-backend');

  try {
    await mkdir(source, { recursive: true });

    const daemonSource = join(source, 'daemon.ts');
    const serverEntry = join(source, 'server.js');
    const highlights = join(REPOSITORY, 'packages/editor/src/code-view/highlights.ts');

    await writeFile(serverEntry, 'export const ok = true;\n');
    await writeFile(
      daemonSource,
      `import { createStreamTokenizer } from ${JSON.stringify(highlights)};
export const runDaemonMain = async () => {
  const { tokenizer } = await createStreamTokenizer({ lang: 'typescript', theme: 'dark-plus' });
  const lines = [...tokenizer.pushCode('const answer = 42;\\n'), ...tokenizer.end()];
  console.log(JSON.stringify({ tokens: lines.flat().length }));
};
`,
    );

    await compileBackendAot({ daemonSource, serverEntry, outfile });
    await rm(source, { recursive: true, force: true });

    const child = Bun.spawn([outfile], { cwd: tmpdir(), stdout: 'pipe', stderr: 'pipe' });

    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(JSON.parse(stdout).tokens).toBeGreaterThan(1);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('compiled backend keeps the Mermaid script it serves to diagram artifacts', async () => {
  const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-mermaid-'));
  const source = join(work, 'source');
  const outfile = join(work, 'out/compiled-backend');

  try {
    await mkdir(join(source, 'assets'), { recursive: true });

    const daemonSource = join(source, 'daemon.ts');
    const serverEntry = join(source, 'server.js');

    await writeFile(
      join(source, 'assets/mermaid.min.js-Ab12Cd34.js'),
      'export default "mermaid.initialize";\n',
    );
    await writeFile(
      serverEntry,
      "export const mermaid = async () => (await import('./assets/mermaid.min.js-Ab12Cd34.js')).default;\n",
    );
    await writeFile(
      daemonSource,
      `export const runDaemonMain = async (_args: string[], runtime: { loadEmbeddedServer?: () => Promise<unknown> }) => {
  const loaded = (await runtime.loadEmbeddedServer?.()) as { mermaid: () => Promise<unknown> };
  console.log(JSON.stringify({ script: await loaded.mermaid() }));
};
`,
    );

    await compileBackendAot({ daemonSource, serverEntry, outfile });
    await rm(source, { recursive: true, force: true });

    const child = Bun.spawn([outfile], { cwd: tmpdir(), stdout: 'pipe', stderr: 'pipe' });

    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ script: 'mermaid.initialize' });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test.each(FORMS)(
  'compiled backend, as %s, runs the profile backup worker after its build directory is gone',
  async (_form, name) => {
    const work = await mkdtemp(join(tmpdir(), 'visor-backend-aot-worker-'));
    const source = join(work, 'source');
    const out = join(work, 'out');
    const outfile = join(out, name);
    const sourceDb = join(work, 'source.sqlite');
    const backupDb = join(work, 'backup.sqlite');

    try {
      await mkdir(source, { recursive: true });
      await mkdir(out, { recursive: true });

      const database = new Database(sourceDb);

      database.run('CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1);');
      database.close();

      const daemonSource = join(source, 'daemon.ts');
      const serverEntry = join(source, 'server.js');
      const profileBackup = join(APP, 'src/server/auth/profiles/profile-backup.ts');

      await writeFile(serverEntry, 'export const ok = true;\n');
      await writeFile(
        daemonSource,
        `import { backupPinnedProfile } from ${JSON.stringify(profileBackup)};
export const runDaemonMain = async (args: string[]) => {
  const result = await backupPinnedProfile({
    profile: { path: args[0]!, assertCurrent: async () => {}, signal: new AbortController().signal } as never,
    destination: args[1]!,
    uid: process.getuid!(),
  });
  console.log(JSON.stringify(result));
};
`,
      );

      await compileBackendAot({
        daemonSource,
        serverEntry,
        outfile,
        workers: BACKEND_AOT_WORKERS.map((worker) => join(APP, worker)),
      });
      await rm(source, { recursive: true, force: true });

      const child = Bun.spawn([...commandFor(outfile), sourceDb, backupDb], {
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
      expect(JSON.parse(stdout).bytes).toBeGreaterThan(0);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  },
);

import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { daemonArguments } from '@visor/shared/build/desktop-runtime';
import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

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

const temporary = temporaryDirectories('visor-backend-aot-');

const OK_SERVER = 'export const ok = true;\n';

type Compiled = {
  name?: string;
  files: { 'daemon.ts': string; 'server.js': string } & Record<string, string>;
  workers?: string[];
  args?: string[];
};

const runCompiled = async ({ name = 'compiled-backend', files, workers, args = [] }: Compiled) => {
  const work = await temporary();
  const source = join(work, 'source');
  const outfile = join(work, 'out', name);

  for (const [path, contents] of Object.entries(files)) {
    await Bun.write(join(source, path), contents);
  }

  await compileBackendAot({
    daemonSource: join(source, 'daemon.ts'),
    serverEntry: join(source, 'server.js'),
    outfile,
    workers,
  });
  await rm(source, { recursive: true, force: true });

  const child = Bun.spawn([...commandFor(outfile), ...args], {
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

  return JSON.parse(stdout);
};

test.each(FORMS)(
  'compiled backend, as %s, resolves external packages from resourcesPath after its build directory is gone',
  async (_form, name) => {
    const printed = await runCompiled({
      name,
      args: [REPOSITORY],
      files: {
        'server.js': `import * as sqlite from '@earendil-works/pi-durable/storage/sqlite';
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
        'daemon.ts': `export const runDaemonMain = async (args: string[], runtime: { loadEmbeddedServer?: () => Promise<unknown> }) => {
  process.chdir(args[0]!);
  const loaded = (await runtime.loadEmbeddedServer?.()) as {
    schemaVersion: number;
    lazyExternals: () => Promise<{ hasEstimate: boolean; providerId: string }>;
  };
  console.log(JSON.stringify({ schemaVersion: loaded.schemaVersion, ...(await loaded.lazyExternals()) }));
};
`,
      },
    });

    expect(printed).toEqual({
      schemaVersion: expect.any(Number),
      hasEstimate: true,
      providerId: 'claude-code',
    });
    expect(printed.schemaVersion).toBeGreaterThan(0);
  },
);

test('compiled backend highlights code, as the server does for code views', async () => {
  const highlights = join(REPOSITORY, 'packages/editor/src/code-view/highlights.ts');

  const { tokens } = await runCompiled({
    files: {
      'server.js': OK_SERVER,
      'daemon.ts': `import { createStreamTokenizer } from ${JSON.stringify(highlights)};
export const runDaemonMain = async () => {
  const { tokenizer } = await createStreamTokenizer({ lang: 'typescript', theme: 'dark-plus' });
  const lines = [...tokenizer.pushCode('const answer = 42;\\n'), ...tokenizer.end()];
  console.log(JSON.stringify({ tokens: lines.flat().length }));
};
`,
    },
  });

  expect(tokens).toBeGreaterThan(1);
});

test('compiled backend keeps the Mermaid script it serves to diagram artifacts', async () => {
  const printed = await runCompiled({
    files: {
      'assets/mermaid.min.js-Ab12Cd34.js': 'export default "mermaid.initialize";\n',
      'server.js':
        "export const mermaid = async () => (await import('./assets/mermaid.min.js-Ab12Cd34.js')).default;\n",
      'daemon.ts': `export const runDaemonMain = async (_args: string[], runtime: { loadEmbeddedServer?: () => Promise<unknown> }) => {
  const loaded = (await runtime.loadEmbeddedServer?.()) as { mermaid: () => Promise<unknown> };
  console.log(JSON.stringify({ script: await loaded.mermaid() }));
};
`,
    },
  });

  expect(printed).toEqual({ script: 'mermaid.initialize' });
});

test.each(FORMS)(
  'compiled backend, as %s, runs the profile backup worker after its build directory is gone',
  async (_form, name) => {
    const profiles = await temporary();
    const sourceDb = join(profiles, 'source.sqlite');
    const database = new Database(sourceDb);

    database.run('CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1);');
    database.close();

    const profileBackup = join(APP, 'src/server/auth/profiles/profile-backup.ts');

    const { bytes } = await runCompiled({
      name,
      args: [sourceDb, join(profiles, 'backup.sqlite')],
      workers: BACKEND_AOT_WORKERS.map((worker) => join(APP, worker)),
      files: {
        'server.js': OK_SERVER,
        'daemon.ts': `import { backupPinnedProfile } from ${JSON.stringify(profileBackup)};
export const runDaemonMain = async (args: string[]) => {
  const result = await backupPinnedProfile({
    profile: { path: args[0]!, assertCurrent: async () => {}, signal: new AbortController().signal } as never,
    destination: args[1]!,
    uid: process.getuid!(),
  });
  console.log(JSON.stringify(result));
};
`,
      },
    });

    expect(bytes).toBeGreaterThan(0);
  },
);

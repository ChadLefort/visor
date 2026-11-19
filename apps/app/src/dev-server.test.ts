import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { childHome, removeChildHomes } from './lib/bun-child.fixture';

afterEach(removeChildHomes);

type DevServerFixture = {
  home: string;
  database: string;
  port: number | undefined;
  origin: string;
};

const spawnDevServer = ({ home, database, port, origin }: DevServerFixture, initialize: boolean) =>
  Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '--no-install',
      '--eval',
      `
          const { bootstrapOwner } = await import(${JSON.stringify(new URL('./server/auth/owner-store.ts', import.meta.url).href)});
          const { defaultSettings } = await import(${JSON.stringify(new URL('./server/settings/settings.ts', import.meta.url).href)});
          if (${initialize}) await bootstrapOwner({ database: process.env.VISOR_DATABASE, origin: ${JSON.stringify(origin)} }, {
            username: 'fixture.owner', name: 'Fixture Owner', email: 'owner@example.invalid', password: 'fixture-only-password'
          }, { ...defaultSettings(), port: ${port}, origin: ${JSON.stringify(origin)} });
          await import(${JSON.stringify(new URL('./dev-server.ts', import.meta.url).href)});
        `,
    ],
    {
      // The app's folder, where Vite finds its config, as `bun run dev` runs it.
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        HOME: home,
        USERPROFILE: home,
        PATH: process.env.PATH,
        VISOR_DATABASE: database,
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH,
      },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      ipc: () => {},
    },
  );

const drainOnceListening = async (child: ReturnType<typeof spawnDevServer>, database: string) => {
  let stdout = '';

  for await (const chunk of child.stdout) {
    stdout += new TextDecoder().decode(chunk);

    if (stdout.includes('Local:')) {
      expect(existsSync(`${database}.lock`)).toBe(true);
      child.send('drain-development');
      break;
    }
  }

  return stdout;
};

test('development IPC drains the real Vite runtime before another process acquires SQLite', async () => {
  const home = await childHome('visor-dev-reload-');
  const database = join(home, 'state.sqlite');
  const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const port = probe.port;

  await probe.stop(true);

  const origin = `http://127.0.0.1:${port}`;

  for (const initialize of [true, false]) {
    const child = spawnDevServer({ home, database, port, origin }, initialize);
    const errors = new Response(child.stderr).text();
    const output = drainOnceListening(child, database);

    try {
      const status = await child.exited;

      expect(status, await errors).toBe(0);
      expect(await output).toContain('Local:');
      expect(await errors).not.toContain('error:');
      expect(existsSync(`${database}.lock`)).toBe(false);
    } finally {
      child.kill();
      await child.exited;
    }
  }
});

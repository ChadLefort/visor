import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { execa } from 'execa';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'visor-entry-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const entries = ['src/index.ts', 'bin/visor.ts'].map((path) => ({
  entry: resolve(import.meta.dir, '..', path),
}));

const run = (entry: string, args: string[]) =>
  execa('bun', ['--no-env-file', entry, ...args], {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home },
    extendEnv: false,
    reject: false,
  });

describe.each(entries)('$entry', ({ entry }) => {
  it('lists the commands it hands to the backend and MCP in the main help', async () => {
    const result = await run(entry, ['--help']);

    expect(result.exitCode).toBe(0);

    const help = Bun.stripANSI(result.stdout);

    for (const name of ['durable', 'auth', 'mcp']) {
      expect(help).toMatch(new RegExp(`^\\s+${name}\\s+\\S.*visor ${name} --help`, 'm'));
    }

    expect(await readdir(home)).not.toContain('.config');
  });

  // On a Mac this would reach the real /Applications/Visor.app; durable-cli.test.ts covers a fake one.
  it.skipIf(process.platform === 'darwin').each(
    [['--help'], ['status'], ['start', '--share'], ['start', '--ai-usage-json']].map((args) => ({
      args,
    })),
  )(
    'hands every durable command to the backend CLI, rather than the TUI or other protocols: %j',
    async ({ args }) => {
      const result = await run(entry, ['durable', ...args]);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain('Visor is unavailable.');
      expect(result.stdout).toBe('');
      expect(await readdir(home)).not.toContain('.config');
    },
  );
});

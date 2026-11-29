import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'visor-entry-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

// The entry, and the development launcher that runs it.
const entries = ['src/index.ts', 'bin/visor.ts'].map((path) => ({
  entry: resolve(import.meta.dir, '..', path),
}));

const run = async (entry: string, args: string[]) => {
  try {
    const result = await exec('bun', ['--no-env-file', entry, ...args], {
      cwd: home,
      env: { PATH: process.env.PATH, HOME: home },
    });

    return { code: 0, ...result };
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      !('stdout' in error) ||
      !('stderr' in error)
    ) {
      throw error;
    }

    return { code: error.code, stdout: String(error.stdout), stderr: String(error.stderr) };
  }
};

describe.each(entries)('$entry', ({ entry }) => {
  it('lists the commands it hands to the backend and MCP in the main help', async () => {
    const result = await run(entry, ['--help']);

    expect(result.code).toBe(0);

    const help = Bun.stripANSI(result.stdout);

    for (const name of ['durable', 'auth', 'mcp'])
      expect(help).toMatch(new RegExp(`^\\s+${name}\\s+\\S.*visor ${name} --help`, 'm'));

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

      expect(result.code).toBe(1);
      expect(result.stderr).toContain('macOS');
      expect(result.stdout).toBe('');
      expect(await readdir(home)).not.toContain('.config');
    },
  );
});

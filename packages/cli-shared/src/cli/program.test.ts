import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { readCliCapabilities } from '@visor/shared/cli/cli-capabilities';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'cli-program-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const run = async (args: string[]) => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      resolve(import.meta.dir, '../../../../apps/cli/bin/visor.ts'),
      ...args,
    ],
    {
      cwd: home,
      env: {
        HOME: home,
        PATH: '/usr/bin:/bin',
        XDG_CONFIG_HOME: join(home, '.config'),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  return { code, stdout, stderr };
};

it('registers shared command groups and nested worktree help', async () => {
  const main = await run(['--help']);
  const worktree = await run(['wt', 'create', '--help']);

  expect(main.code).toBe(0);

  for (const command of [
    'menu',
    'wt',
    'kill',
    'ports',
    'status',
    'skill',
    'proxy',
    'config',
    'timeline',
  ]) {
    expect(main.stdout).toContain(command);
  }

  expect(worktree.code).toBe(0);
  expect(worktree.stdout).toContain('local|origin');
  expect(worktree.stdout).toContain('create');
});

it('keeps completions available with a broken config but refuses configured commands', async () => {
  const config = join(home, '.config', 'visor', 'default');

  await mkdir(config, { recursive: true });
  await writeFile(join(config, 'config.json'), '{broken');

  const completion = await run(['completions']);
  const ports = await run(['ports']);

  expect(completion.code).toBe(0);
  expect(completion.stdout).toContain('#compdef visor');
  expect(completion.stdout).toContain('config');
  expect(ports.code).toBe(1);
  expect(ports.stderr).toContain('not valid JSON');
  expect(ports.stderr).toContain('Fix it with: visor config');
});

it('answers the capabilities probe', async () => {
  const probe = await run(['capabilities']);

  expect(probe.code).toBe(0);
  expect(readCliCapabilities(JSON.parse(probe.stdout))).toEqual({
    status: 'ready',
    cli: { id: 'default', name: 'Visor', version: expect.any(String) },
    capabilities: ['workspaces', 'environment-check', 'skills', 'vm-copies'],
    others: [],
  });
});

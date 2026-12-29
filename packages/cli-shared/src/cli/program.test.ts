import { afterEach, beforeEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { readCliCapabilities } from '@visor/shared/cli/cli-capabilities';
import { execa } from 'execa';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'cli-program-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const run = async (args: string[], { cwd = home, path = '/usr/bin:/bin' } = {}) => {
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      resolve(import.meta.dir, '../../../../apps/cli/bin/visor.ts'),
      ...args,
    ],
    {
      cwd,
      env: {
        HOME: home,
        PATH: path,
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

  expect(main.stdout).toContain('Docs: https://visor.chadlefort.com/docs/settings/cli/');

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

it("wt remove deletes the worktree's own VM with it", async () => {
  const root = await realpath(home);
  const repo = join(root, 'shop');
  const box = join(root, 'shop.worktrees', 'box');
  const bin = join(root, 'bin');
  const vm = JSON.stringify({ vms: [{ name: 'box-vm', folder: box, status: 'Running' }] });
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false'];

  await execa('git', ['init', '-q', '-b', 'main', repo]);
  await execa('git', [...identity, 'commit', '-qm', 'init', '--allow-empty'], { cwd: repo });
  await execa('git', ['worktree', 'add', '-q', '-b', 'box', box], { cwd: repo });
  await writeFile(
    join(repo, '.git', 'worktrees', 'box', 'managed-vm.json'),
    JSON.stringify({ folder: box }),
  );
  await mkdir(bin);
  await writeFile(
    join(bin, 'devvm'),
    `#!/bin/sh
echo "$*" >> '${root}/calls'
case "$1" in
  ls) echo '${vm}' ;;
  secret) echo '{"secrets":[]}' ;;
esac
`,
    { mode: 0o755 },
  );

  const removed = await run(['wt', 'remove', 'box'], { cwd: repo, path: `${bin}:/usr/bin:/bin` });

  expect(removed.stderr).toBe('');
  expect(removed.code).toBe(0);
  expect(await readFile(join(root, 'calls'), 'utf8')).toMatch(/^rm .*--force/m);
  expect(existsSync(box)).toBe(false);
});

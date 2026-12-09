import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { runAllDiagnostics } from '@visor/cli-shared/features/env-tools/diagnostics';
import type { ExecResult } from '@visor/cli-shared/process/shell';

type Answers = Partial<Record<string, (args: string[]) => Partial<ExecResult>>>;

const healthy: Answers = {
  node: () => ({ stdout: 'v20.0.0' }),
  git: () => ({ stdout: '## main' }),
  pg_isready: () => ({}),
};

const fakeRun =
  (answers: Answers) =>
  async (command: string, args: string[]): Promise<ExecResult> => {
    const answer = (answers[command] ?? healthy[command])?.(args);

    return answer
      ? { exitCode: 0, stdout: '', stderr: '', ...answer }
      : { exitCode: 1, stdout: '', stderr: '' };
  };

let cwd: string;

const executable = (path: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, '#!/bin/sh\n', { mode: 0o755 });
};

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'diagnostics-'));
  writeFileSync(join(cwd, 'package.json'), '{}');
  executable(join(cwd, 'bin', 'pg_isready'));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

const diagnose = (answers: Answers = {}) =>
  runAllDiagnostics(
    { tools: ['op', 'nx', 'jq'], databaseHost: 'localhost' },
    { run: fakeRun(answers), cwd, path: join(cwd, 'bin') },
  );

const check = async (label: string, answers: Answers = {}) =>
  (await diagnose(answers)).find((result) => result.label === label);

it('checks only shared prerequisites without provider requirements', async () => {
  const checks = await runAllDiagnostics(undefined, { run: fakeRun({}), cwd });

  expect(checks.map(({ label }) => label)).toEqual(['Node.js', 'Git', 'Dependencies']);
});

it('lists Node, the tools, Git, the database and the dependencies, in that order', async () => {
  expect((await diagnose()).map(({ label }) => label)).toEqual([
    'Node.js',
    'op',
    'nx',
    'jq',
    'Git',
    'PostgreSQL',
    'Dependencies',
  ]);
});

it.each<[string, Answers, { status: 'ok' | 'warn' | 'error'; detail?: string }]>([
  ['Node.js', { node: () => ({ stdout: 'v20.11.0' }) }, { status: 'ok', detail: 'v20.11.0' }],
  ['Node.js', { node: () => ({ exitCode: 1 }) }, { status: 'error', detail: 'not found' }],
  [
    'Git',
    {
      git: () => ({
        stdout: '## feature/test...origin/feature/test [ahead 2]\n M src/index.ts\n?? new-file.ts',
      }),
    },
    { status: 'warn', detail: 'feature/test, 2 uncommitted, 2 ahead' },
  ],
  [
    'PostgreSQL',
    { pg_isready: () => ({ exitCode: 2, stderr: 'no response' }) },
    { status: 'error', detail: 'not reachable' },
  ],
])('%s reads %j as %j', async (label, answers, expected) => {
  expect(await check(label, answers)).toEqual({ label, ...expected });
});

it('finds tools on PATH and in node_modules/.bin up the tree without running them', async () => {
  const workspace = join(cwd, 'packages', 'app');
  const bin = join(cwd, 'bin');
  const commands: string[] = [];

  executable(join(bin, 'op'));
  executable(join(cwd, 'node_modules', '.bin', 'nx'));
  executable(join(workspace, 'node_modules', '.bin', 'jq'));

  const checks = await runAllDiagnostics(
    { tools: ['op', 'nx', 'jq', 'visor-missing-tool'] },
    {
      cwd: workspace,
      path: bin,
      run: async (command) => {
        commands.push(command);

        return { exitCode: 0, stdout: 'v20.0.0', stderr: '' };
      },
    },
  );

  expect(checks.slice(1, 5)).toEqual([
    { label: 'op', status: 'ok' },
    { label: 'nx', status: 'ok' },
    { label: 'jq', status: 'ok' },
    { label: 'visor-missing-tool', status: 'warn', detail: 'not installed' },
  ]);
  expect(commands.toSorted()).toEqual(['git', 'node']);
});

it('warns without running pg_isready when it is not on PATH', async () => {
  rmSync(join(cwd, 'bin', 'pg_isready'));

  const unexpected = () => {
    throw new Error('pg_isready ran');
  };

  expect(await check('PostgreSQL', { pg_isready: unexpected })).toEqual({
    label: 'PostgreSQL',
    status: 'warn',
    detail: 'pg_isready not installed',
  });
});

it('warns when no supported lockfile exists', async () => {
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'npm@10.0.0' }));

  expect(await check('Dependencies')).toEqual({
    label: 'Dependencies',
    status: 'warn',
    detail: 'no supported lockfile found',
  });
});

it('warns when node_modules is missing', async () => {
  writeFileSync(join(cwd, 'package-lock.json'), '');

  expect(await check('Dependencies')).toEqual({
    label: 'Dependencies',
    status: 'warn',
    detail: 'node_modules is missing',
  });
});

it.each([
  ['bun.lock', null, 'bun'],
  ['package-lock.json', '.package-lock.json', 'npm'],
  ['pnpm-lock.yaml', '.pnpm/lock.yaml', 'pnpm'],
  ['yarn.lock', '.yarn-integrity', 'yarn'],
] as const)('reports installed dependencies for %s', async (lockfile, marker, manager) => {
  const nodeModules = join(cwd, 'node_modules');

  mkdirSync(nodeModules);
  writeFileSync(join(cwd, lockfile), '');

  if (marker) {
    const markerPath = join(nodeModules, marker);

    mkdirSync(dirname(markerPath), { recursive: true });
    writeFileSync(markerPath, '');
  }

  expect(await check('Dependencies')).toEqual({
    label: 'Dependencies',
    status: 'ok',
    detail: `${manager} dependencies installed`,
  });
});

it('warns when the lockfile is newer than installed state', async () => {
  const nodeModules = join(cwd, 'node_modules');
  const lockfile = join(cwd, 'package-lock.json');
  const marker = join(nodeModules, '.package-lock.json');

  mkdirSync(nodeModules);
  writeFileSync(lockfile, '');
  writeFileSync(marker, '');
  utimesSync(marker, new Date(1000), new Date(1000));
  utimesSync(lockfile, new Date(2000), new Date(2000));

  expect(await check('Dependencies')).toEqual({
    label: 'Dependencies',
    status: 'warn',
    detail: 'package-lock.json is newer than installed state',
  });
});

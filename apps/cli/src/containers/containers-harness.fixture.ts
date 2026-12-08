import { afterAll, beforeAll } from 'bun:test';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { execa } from 'execa';

import { resultSchema } from './containers-steps.fixture';
import type { Script } from './containers-steps.fixture';

const exec = promisify(execFile);
const DRIVER = resolve(__dirname, 'containers-driver.fixture.tsx');

// The owner's hooks, signing and identity stay out of the throwaway repository.
const git = (cwd: string, ...args: string[]) =>
  execa(
    'git',
    [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      ...args,
    ],
    { cwd },
  );

const WORKTREES = ['box', 'fresh', 'hosted'];

const temporaryDirectory = async () =>
  realpath(await mkdtemp(join(tmpdir(), 'visor-dev-containers-')));

const buildRepository = async (directory: string) => {
  const repo = join(directory, 'repo');
  const root = join(directory, 'repo.worktrees');

  await mkdir(join(directory, 'home'));
  await mkdir(repo);
  await git(repo, 'init', '--quiet', '--initial-branch=main');
  await writeFile(join(repo, 'README.md'), 'fixture\n');
  await git(repo, 'add', '.');
  await git(repo, 'commit', '--quiet', '-m', 'init');

  for (const name of WORKTREES) {
    await git(repo, 'worktree', 'add', '--quiet', '-b', name, join(root, name));
  }

  const boxGit = (await git(join(root, 'box'), 'rev-parse', '--absolute-git-dir')).stdout.trim();

  await writeFile(join(boxGit, 'managed-container.json'), '{}');
  await mkdir(join(root, 'hosted', 'node_modules', 'astro'), { recursive: true });
};

const sandbox = (directory: string) => {
  const home = join(directory, 'home');
  const repo = join(directory, 'repo');
  const root = join(directory, 'repo.worktrees');

  const render = async (
    script: Omit<Script, 'repo' | 'root' | 'width' | 'height' | 'running'> &
      Partial<Pick<Script, 'width' | 'height' | 'running'>>,
  ) => {
    const { stdout } = await exec(
      process.execPath,
      [DRIVER, JSON.stringify({ width: 100, height: 30, running: [], ...script, repo, root })],
      {
        cwd: directory,
        timeout: 30_000,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          HOME: home,
          XDG_CONFIG_HOME: join(home, '.config'),
          XDG_CACHE_HOME: join(home, '.cache'),
          XDG_DATA_HOME: join(home, '.local/share'),
          // Only git is real; Docker and the managed commands are fixtures.
          PATH: process.env.PATH ?? '',
        },
      },
    );

    const result = resultSchema.parse(JSON.parse(stdout.trim().split('\n').at(-1) ?? '{}'));

    if (result.error) throw new Error(result.error);

    return result;
  };

  return {
    repo,
    root,
    render,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
};

export const devContainerSandboxes = () => {
  let template = '';

  beforeAll(async () => {
    template = await temporaryDirectory();
    await buildRepository(template);
  });

  afterAll(async () => {
    if (template) await rm(template, { recursive: true, force: true });
  });

  return async () => {
    const directory = await temporaryDirectory();

    await cp(template, directory, { recursive: true });
    await git(
      join(directory, 'repo'),
      'worktree',
      'repair',
      ...WORKTREES.map((name) => join(directory, 'repo.worktrees', name)),
    );

    return sandbox(directory);
  };
};

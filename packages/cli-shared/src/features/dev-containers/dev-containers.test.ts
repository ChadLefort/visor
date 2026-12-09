import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { managedClient } from '@visor/cli-shared/managed/client';
import type { ManagedRunner } from '@visor/cli-shared/managed/client';
import { splitFailure } from '@visor/cli-shared/managed/containers/failure';
import { execa } from 'execa';

import {
  listDevWorktrees,
  restartContainer,
  runningServices,
  startContainer,
} from './dev-containers';
import type { DevWorktree } from './dev-containers';

const docker = {
  ready: async () => true,
  workspaces: async () => [],
  run: async () => {
    throw new Error('These tests run no Docker.');
  },
};

const RUNNING = {
  running: true,
  services: [
    { service: 'astro-site', port: 54_001, origin: 'http://box.astro-site.repo.localhost' },
  ],
  container: { project: 'pi-box' },
};

const fixture = (answers: Record<string, unknown>) => {
  const calls: [string, object][] = [];

  const run: ManagedRunner = async (command, input) => {
    calls.push([command, input]);

    return { ok: true, result: answers[command] };
  };

  return {
    calls,
    managed: managedClient({
      select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
      run,
      docker,
    }),
  };
};

describe('splitFailure', () => {
  it("splits the CLI's message, the output's end and the log's path", () => {
    const failure = splitFailure(
      new Error(
        'Container command failed. Check Docker Desktop, images and private package access.\nLast output:\nnpm ERR! 404\nnpm ERR! token=ghp_abcdefghijklmnopqrstuvwxyz0123\nFull output: /repo/.git/worktrees/box/managed-container.log',
      ),
    );

    expect(failure.message).toBe(
      'Container command failed. Check Docker Desktop, images and private package access.',
    );
    expect(failure.tail).toEqual(['npm ERR! 404', 'npm ERR! token=[redacted]']);
    expect(failure.log).toBe('/repo/.git/worktrees/box/managed-container.log');
  });

  it('keeps a refusal with no output whole', () => {
    expect(splitFailure(new Error('This worktree uses container mode.'))).toEqual({
      message: 'This worktree uses container mode.',
      tail: [],
    });
  });
});

describe('startContainer', () => {
  const worktree = (mode: DevWorktree['mode']): DevWorktree => ({
    name: 'PROJ-7-box',
    path: '/w/PROJ-7-box',
    branch: 'PROJ-7-box',
    mode,
  });

  it('prepares a worktree in container mode first, named by its ticket as Visor names it, then starts it', async () => {
    const { calls, managed } = fixture({
      prepare: { workspace: '/w/PROJ-7-box', branch: 'PROJ-7-box', baseCommit: 'abc123' },
      start: {
        services: RUNNING.services,
        container: RUNNING.container,
        notes: ['Sign in as admin'],
      },
    });

    const stages: string[] = [];

    const started = await startContainer(
      managed,
      { repo: '/repo', worktree: worktree('new'), services: ['astro-site'] },
      (stage) => stages.push(stage),
    );

    expect(stages).toEqual(['prepare', 'start']);
    expect(calls).toEqual([
      [
        'prepare',
        {
          sourceRepo: '/repo',
          root: '/w',
          name: 'PROJ-7-box',
          branch: 'PROJ-7-box',
          mode: 'container',
          host: 'proj-7',
          setupFiles: [],
        },
      ],
      ['start', { workspace: '/w/PROJ-7-box', services: ['astro-site'], mode: 'container' }],
    ]);
    expect(started.status.services).toEqual(RUNNING.services);
    expect(started.notes).toEqual(['Sign in as admin']);
  });

  it('only starts a worktree that is already a container', async () => {
    const { calls, managed } = fixture({ start: { services: [], container: RUNNING.container } });

    await startContainer(
      managed,
      { repo: '/repo', worktree: worktree('container'), services: [] },
      () => {},
    );

    expect(calls.map(([command]) => command)).toEqual(['start']);
  });

  it('restarts by stopping and starting the services that were running', async () => {
    const { calls, managed } = fixture({
      stop: { stopped: 1 },
      start: { services: RUNNING.services },
    });

    await restartContainer(
      managed,
      '/w/PROJ-7-box',
      runningServices({ ...RUNNING, phone: [] }),
      () => {},
    );

    expect(calls).toEqual([
      ['stop', { workspace: '/w/PROJ-7-box' }],
      ['start', { workspace: '/w/PROJ-7-box', services: ['astro-site'], mode: 'container' }],
    ]);
  });
});

describe('listDevWorktrees', () => {
  let directory: string;
  let repo: string;
  let root: string;

  // The owner's hooks and signing stay out of a throwaway repo.
  const git = (cwd: string, ...args: string[]) =>
    execa('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], {
      cwd,
    });

  beforeAll(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'dev-containers-')));
    repo = join(directory, 'repo');
    root = join(directory, 'repo.worktrees');
    await mkdir(repo);
    await git(repo, 'init', '--quiet', '--initial-branch=main');
    await writeFile(join(repo, 'README.md'), 'fixture\n');
    await git(repo, 'add', '.');
    await git(
      repo,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '-qm',
      'init',
    );

    for (const name of ['box', 'hosted', 'fresh']) {
      await git(repo, 'worktree', 'add', '--quiet', '-b', name, join(root, name));
    }

    // A container worktree keeps its container state in its git directory; a host one has packages.
    const boxGit = (await git(join(root, 'box'), 'rev-parse', '--absolute-git-dir')).stdout.trim();

    await writeFile(join(boxGit, 'managed-container.json'), '{}');
    await mkdir(join(root, 'hosted', 'node_modules', 'astro'), { recursive: true });
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('gives each worktree its runtime and asks only containers for their status', async () => {
    const { calls, managed } = fixture({ status: { ...RUNNING, phone: [] } });

    const worktrees = await listDevWorktrees(managed, repo, root);
    const byName = Object.fromEntries(worktrees.map((worktree) => [worktree.name, worktree]));

    expect(byName.box?.mode).toBe('container');
    expect(byName.box?.status?.running).toBe(true);
    expect(byName.hosted?.mode).toBe('host');
    expect(byName.fresh?.mode).toBe('new');
    expect(calls).toEqual([['status', { workspace: join(root, 'box') }]]);
  });

  it("keeps a container whose status can't be read, with the reason", async () => {
    const run: ManagedRunner = async () => ({ ok: false, error: 'Docker is not running.' });

    const worktrees = await listDevWorktrees(
      managedClient({
        select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
        run,
        docker,
      }),
      repo,
      root,
    );

    expect(worktrees.find(({ name }) => name === 'box')?.error).toBe('Docker is not running.');
  });

  it('shows a worktree whose directory is gone as new rather than failing the list', async () => {
    await git(repo, 'worktree', 'add', '--quiet', '-b', 'gone', join(root, 'gone'));
    await rm(join(root, 'gone'), { recursive: true, force: true });

    const { managed } = fixture({ status: { ...RUNNING, phone: [] } });
    const worktrees = await listDevWorktrees(managed, repo, root);

    expect(worktrees.find(({ name }) => name === 'gone')?.mode).toBe('new');
    expect(worktrees.find(({ name }) => name === 'box')?.mode).toBe('container');
  });
});

import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createRepositoryProvider,
  directoryRepositories,
  isRepository,
  repositoryProviders,
  requireProject,
} from './repositories';

const roots: string[] = [];
const ownerCli = process.env.VISOR_CLI_PATH;

afterEach(async () => {
  mock.restore();

  if (ownerCli === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = ownerCli;

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const directory = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-projects-')));

  roots.push(root);
  await mkdir(join(root, 'site', '.git'), { recursive: true });
  await mkdir(join(root, 'api', '.git'), { recursive: true });
  await mkdir(join(root, 'notes'));
  await mkdir(join(root, '.cache', '.git'), { recursive: true });
  await mkdir(join(root, 'site-fix'));
  await writeFile(join(root, 'site-fix', '.git'), `gitdir: ${join(root, 'site', '.git')}\n`);

  return root;
};

test("offers a directory's repositories, leaving out worktrees, hidden directories and plain ones", async () => {
  const root = await directory();

  expect(await directoryRepositories(root)).toEqual([
    { path: join(root, 'api'), name: 'api' },
    { path: join(root, 'site'), name: 'site' },
  ]);
  expect(await directoryRepositories(join(root, 'missing'))).toEqual([]);
});

test('a worktree still counts as a repository when picked on its own', async () => {
  const root = await directory();

  expect(await isRepository(join(root, 'site-fix'))).toBe(true);
  expect(await isRepository(join(root, 'notes'))).toBe(false);
});

test('tasks can only use a project', () => {
  expect(requireProject(['/work/site'], '/work/site')).toBe('/work/site');
  expect(() => requireProject(['/work/site'], '/work/notes')).toThrow(
    'Choose one of your projects.',
  );
});

test('says which provider visor picks for each project', async () => {
  const providerOf = async (path: string) =>
    path === '/work/monorepo' ? { id: 'monorepo', generic: false } : undefined;

  expect(await repositoryProviders(['/work/monorepo', '/work/site'], providerOf)).toEqual([
    { path: '/work/monorepo', provider: { id: 'monorepo', generic: false } },
    { path: '/work/site', provider: undefined },
  ]);
});

test('asks visor about each repository once per build of it, and gives up on a slow answer', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-provider-')));
  const cli = join(directory, 'visor');

  roots.push(directory);
  await writeFile(cli, '#!/bin/sh\n');
  await chmod(cli, 0o755);
  process.env.VISOR_CLI_PATH = cli;

  const ask = mock(async (path: string, _executable: string, _signal: AbortSignal) =>
    path === '/monorepo' ? { id: 'monorepo', generic: false } : { id: 'generic', generic: true },
  );

  const providerOf = createRepositoryProvider(ask);

  expect(await providerOf('/monorepo')).toEqual({ id: 'monorepo', generic: false });
  expect(await providerOf('/monorepo')).toEqual({ id: 'monorepo', generic: false });
  expect(await providerOf('/site')).toEqual({ id: 'generic', generic: true });
  expect(ask).toHaveBeenCalledTimes(2);

  await utimes(cli, new Date(), new Date(Date.now() + 60_000));
  await providerOf('/monorepo');
  expect(ask).toHaveBeenCalledTimes(3);

  const hung = mock(
    (_path: string, _executable: string, signal: AbortSignal) =>
      new Promise<never>((_resolve, reject) => {
        signal.throwIfAborted();
        signal.addEventListener('abort', () => reject(new Error('stopped')));
      }),
  );

  const clock = new AbortController();

  spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);

  const slow = createRepositoryProvider(hung);
  const answer = slow('/monorepo');

  clock.abort();
  expect(await answer).toBeUndefined();
  expect(await slow('/monorepo')).toBeUndefined();
  expect(hung).toHaveBeenCalledTimes(2);

  process.env.VISOR_CLI_PATH = join(directory, 'missing');

  expect(await createRepositoryProvider(ask)('/monorepo')).toBeUndefined();
  expect(ask).toHaveBeenCalledTimes(3);
});

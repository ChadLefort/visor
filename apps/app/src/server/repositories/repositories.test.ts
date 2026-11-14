import { afterEach, expect, mock, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createRepositoryProvider,
  folderRepositories,
  isRepository,
  repositoryProviders,
  requireProject,
} from './repositories';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const folder = async () => {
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

test("offers a folder's repositories, leaving out worktrees, hidden folders and plain ones", async () => {
  const root = await folder();

  expect(await folderRepositories(root)).toEqual([
    { path: join(root, 'api'), name: 'api' },
    { path: join(root, 'site'), name: 'site' },
  ]);
  expect(await folderRepositories(join(root, 'missing'))).toEqual([]);
});

test('a worktree still counts as a repository when picked on its own', async () => {
  const root = await folder();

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
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'visor-provider-')));
  const cli = join(folder, 'visor');

  roots.push(folder);
  await writeFile(cli, 'visor');

  const ask = mock(async (path: string, _executable: string, _signal: AbortSignal) =>
    path === '/monorepo' ? { id: 'monorepo', generic: false } : { id: 'personal', generic: true },
  );

  const providerOf = createRepositoryProvider({ find: () => cli, ask, timeout: 100 });

  expect(await providerOf('/monorepo')).toEqual({ id: 'monorepo', generic: false });
  expect(await providerOf('/monorepo')).toEqual({ id: 'monorepo', generic: false });
  expect(await providerOf('/site')).toEqual({ id: 'personal', generic: true });
  expect(ask).toHaveBeenCalledTimes(2);

  // A rebuilt visor is asked again.
  await utimes(cli, new Date(), new Date(Date.now() + 60_000));
  await providerOf('/monorepo');
  expect(ask).toHaveBeenCalledTimes(3);

  // One that hangs is stopped at the timeout, says nothing, and is asked again next time.
  const hung = mock(
    (_path: string, _executable: string, signal: AbortSignal) =>
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('stopped')));
      }),
  );

  const slow = createRepositoryProvider({ find: () => cli, ask: hung, timeout: 100 });

  expect(await slow('/monorepo')).toBeUndefined();
  expect(await slow('/monorepo')).toBeUndefined();
  expect(hung).toHaveBeenCalledTimes(2);

  // No CLI, or one never built, is never run.
  const unbuilt = createRepositoryProvider({ find: () => join(folder, 'missing'), ask });

  expect(await unbuilt('/monorepo')).toBeUndefined();
  expect(ask).toHaveBeenCalledTimes(3);
});

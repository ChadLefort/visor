import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdir, mkdtemp, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { directoryRepositories } from '~/server/repositories/repositories';

import { codeDirectories, codeDirectoryCheck } from './directories';

const projects = [{ name: 'Site', path: '/code/site' }];
const items = [{ key: 'PROJ-1', workspace: '/worktrees/PROJ-1', repository: '/code/legacy' }];

afterEach(() => setSystemTime());

test("names worktrees first, then projects and the items' repositories", () => {
  const listed = codeDirectories(items, projects);

  expect(listed.map((directory) => directory.path)).toEqual([
    '/worktrees/PROJ-1',
    '/code/site',
    '/code/legacy',
  ]);
  expect(listed[0]?.mainCheckout).toBe('/code/legacy');
  expect(listed[1]?.mainCheckout).toBeUndefined();
  expect(listed[2]?.mainCheckout).toBeUndefined();
  expect(codeDirectories([], projects)[0]).toMatchObject({
    path: '/code/site',
    name: 'Site',
  });
  expect(
    codeDirectories([{ key: 'PROJ-2', workspace: '/code/site', repository: '/code/site' }], [])[0]
      ?.mainCheckout,
  ).toBeUndefined();
  expect(
    codeDirectories([{ key: 'PROJ-3', workspace: '/worktrees/PROJ-3' }], [])[0]?.mainCheckout,
  ).toBeUndefined();
});

const openCheck = () => {
  const state = { folders: ['/code/site', '/worktrees/PROJ-1'], version: 0, reads: 0 };

  const check = codeDirectoryCheck(
    async () => {
      state.reads++;

      return state.folders;
    },
    () => state.version,
    2000,
  );

  return { state, check };
};

test('reads the directories once while nothing commits, and refuses anything else', async () => {
  const { state, check } = openCheck();

  expect(await check.allowed('/code/site')).toBe(true);
  expect(await check.allowed('/worktrees/PROJ-1')).toBe(true);
  expect(await check.allowed('/etc')).toBe(false);
  expect(state.reads).toBe(1);
});

test('a removed directory stops being allowed at the next commit', async () => {
  const { state, check } = openCheck();

  expect(await check.allowed('/worktrees/PROJ-1')).toBe(true);

  state.folders = ['/code/site'];
  state.version++;

  expect(await check.allowed('/worktrees/PROJ-1')).toBe(false);
});

test('a directory gone without a commit stops being allowed within the time limit', async () => {
  const { state, check } = openCheck();

  setSystemTime(new Date('2026-11-01T12:00:00Z'));
  expect(await check.allowed('/code/site')).toBe(true);

  state.folders = [];
  setSystemTime(new Date('2026-11-01T12:00:01Z'));
  expect(await check.allowed('/code/site')).toBe(true);

  setSystemTime(new Date('2026-11-01T12:00:02Z'));
  expect(await check.allowed('/code/site')).toBe(false);
});

test('reads again at once after forget, and after a failed read', async () => {
  const { state, check } = openCheck();

  expect(await check.allowed('/code/site')).toBe(true);

  state.folders = [];
  check.forget();
  expect(await check.allowed('/code/site')).toBe(false);

  const failing = codeDirectoryCheck(
    async () => {
      state.reads++;

      if (state.reads === 3) throw new Error('Board unavailable.');

      return ['/code/site'];
    },
    () => 0,
    2000,
  );

  await expect(failing.allowed('/code/site')).rejects.toThrow('Board unavailable.');
  expect(await failing.allowed('/code/site')).toBe(true);
});

test('a repository renamed away and replaced by a symlink is refused at once', async () => {
  const projectsDirectory = await mkdtemp(join(tmpdir(), 'visor-projects-'));
  const elsewhere = await mkdtemp(join(tmpdir(), 'visor-elsewhere-'));
  const repository = join(projectsDirectory, 'api');

  try {
    await mkdir(join(repository, '.git'), { recursive: true });

    const check = codeDirectoryCheck(
      async () => (await directoryRepositories(projectsDirectory)).map((item) => item.path),
      () => 0,
      2000,
    );

    expect(await check.allowed(repository)).toBe(true);

    await rename(repository, join(projectsDirectory, 'api-old'));
    await symlink(elsewhere, repository);

    expect(await check.allowed(repository)).toBe(false);
    expect(await check.allowed(join(projectsDirectory, 'api-old'))).toBe(true);
  } finally {
    await rm(projectsDirectory, { recursive: true, force: true });
    await rm(elsewhere, { recursive: true, force: true });
  }
});

test('a directory replaced by another directory is asked about afresh, once', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-folders-'));
  const directory = join(root, 'site');
  let reads = 0;

  try {
    await mkdir(directory);

    const check = codeDirectoryCheck(
      async () => {
        reads++;

        return [directory];
      },
      () => 0,
      2000,
    );

    expect(await check.allowed(directory)).toBe(true);
    expect(await check.allowed(directory)).toBe(true);
    expect(reads).toBe(1);

    await rename(directory, join(root, 'site-old'));
    await mkdir(directory);

    expect(await check.allowed(directory)).toBe(true);
    expect(await check.allowed(directory)).toBe(true);
    expect(reads).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

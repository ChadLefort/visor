import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdir, mkdtemp, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { folderRepositories } from '@/server/repositories/repositories';

import { codeFolderCheck, codeFolders } from './folders';

const projects = [{ name: 'Site', path: '/code/site' }];
const items = [{ key: 'PROJ-1', workspace: '/worktrees/PROJ-1', repository: '/code/legacy' }];

afterEach(() => setSystemTime());

test("names worktrees first, then projects and the items' repositories", () => {
  expect(codeFolders(items, projects).map((folder) => folder.path)).toEqual([
    '/worktrees/PROJ-1',
    '/code/site',
    '/code/legacy',
  ]);
  expect(codeFolders([], projects)[0]).toMatchObject({
    path: '/code/site',
    name: 'Site',
  });
});

const openCheck = () => {
  const state = { folders: ['/code/site', '/worktrees/PROJ-1'], version: 0, reads: 0 };

  const check = codeFolderCheck(
    async () => {
      state.reads++;

      return state.folders;
    },
    () => state.version,
    2_000,
  );

  return { state, check };
};

test('reads the folders once while nothing commits, and refuses anything else', async () => {
  const { state, check } = openCheck();

  expect(await check.allowed('/code/site')).toBe(true);
  expect(await check.allowed('/worktrees/PROJ-1')).toBe(true);
  expect(await check.allowed('/etc')).toBe(false);
  expect(state.reads).toBe(1);
});

test('a removed folder stops being allowed at the next commit', async () => {
  const { state, check } = openCheck();

  expect(await check.allowed('/worktrees/PROJ-1')).toBe(true);

  state.folders = ['/code/site'];
  state.version++;

  expect(await check.allowed('/worktrees/PROJ-1')).toBe(false);
});

test('a folder gone without a commit stops being allowed within the time limit', async () => {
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

  const failing = codeFolderCheck(
    async () => {
      state.reads++;

      if (state.reads === 3) throw new Error('Board unavailable.');

      return ['/code/site'];
    },
    () => 0,
    2_000,
  );

  await expect(failing.allowed('/code/site')).rejects.toThrow('Board unavailable.');
  expect(await failing.allowed('/code/site')).toBe(true);
});

test('a repository renamed away and replaced by a symlink is refused at once', async () => {
  const projectsFolder = await mkdtemp(join(tmpdir(), 'visor-projects-'));
  const elsewhere = await mkdtemp(join(tmpdir(), 'visor-elsewhere-'));
  const repository = join(projectsFolder, 'api');

  try {
    await mkdir(join(repository, '.git'), { recursive: true });

    const check = codeFolderCheck(
      async () => (await folderRepositories(projectsFolder)).map((item) => item.path),
      () => 0,
      2_000,
    );

    expect(await check.allowed(repository)).toBe(true);

    await rename(repository, join(projectsFolder, 'api-old'));
    await symlink(elsewhere, repository);

    expect(await check.allowed(repository)).toBe(false);
    expect(await check.allowed(join(projectsFolder, 'api-old'))).toBe(true);
  } finally {
    await rm(projectsFolder, { recursive: true, force: true });
    await rm(elsewhere, { recursive: true, force: true });
  }
});

test('a folder replaced by another folder is asked about afresh, once', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-folders-'));
  const folder = join(root, 'site');
  let reads = 0;

  try {
    await mkdir(folder);

    const check = codeFolderCheck(
      async () => {
        reads++;

        return [folder];
      },
      () => 0,
      2_000,
    );

    expect(await check.allowed(folder)).toBe(true);
    expect(await check.allowed(folder)).toBe(true);
    expect(reads).toBe(1);

    await rename(folder, join(root, 'site-old'));
    await mkdir(folder);

    expect(await check.allowed(folder)).toBe(true);
    expect(await check.allowed(folder)).toBe(true);
    expect(reads).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

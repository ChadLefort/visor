import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCloner, repositoryAddress } from './clone';
import type { CloneRepository } from './clone';

const cleanup: string[] = [];

afterEach(async () => {
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

test('only a host and a path of plain parts make an address Visor clones', () => {
  expect(repositoryAddress('github.com/acme/site')).toEqual({
    host: 'github.com',
    path: ['acme', 'site'],
  });
  expect(repositoryAddress('gitlab.example.com/group/sub/site')).toMatchObject({
    path: ['group', 'sub', 'site'],
  });

  for (const identity of [
    'github.com/acme',
    'github.com:22/acme/site',
    'user@github.com/acme/site',
    'github.com/-acme/site',
    'github.com/acme/.site',
    'github.com/acme/site.git',
    'localhost/acme/site',
    '127.0.0.1/acme/site',
    '169.254.169.254/latest/meta-data',
    '10.0.0.1/acme/site',
    '[::1]/acme/site',
    'intranet/acme/site',
    'ext::sh/acme/site',
    '/tmp/acme/site',
    'github.com/acme/../site',
  ]) {
    expect(repositoryAddress(identity)).toBeUndefined();
  }
});

const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
};

const localHost = async (origin: string) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-clone-')));
  const source = join(directory, 'source');
  const bare = join(directory, 'bare.git');

  cleanup.push(directory);
  Bun.spawnSync(['mkdir', '-p', source, join(directory, 'clones')]);
  git(source, 'init', '-q', '-b', 'main');
  git(source, 'commit', '-q', '--allow-empty', '-m', 'Start');
  git(directory, 'clone', '-q', '--bare', source, bare);

  const clone: CloneRepository = async (_address, target) => {
    git(directory, 'clone', '-q', bare, target);
    git(target, 'remote', 'set-url', 'origin', origin);
  };

  return { folder: directory, cloneFolder: join(directory, 'clones'), clone };
};

const RULES = { home: await realpath(tmpdir()), profile: '/nonexistent-profile' };

const cloneWith =
  (
    cloneDirectory: string,
    clone: CloneRepository,
    addProject: (path: string) => Promise<unknown> = async () => undefined,
    cloneInto = createCloner(),
  ) =>
  (identity: string) =>
    cloneInto({ identity, cloneFolder: cloneDirectory, rules: RULES, clone, addProject });

test('a clone lands in a new directory of the clone directory and becomes a project', async () => {
  const { cloneFolder: cloneDirectory, clone } = await localHost('git@github.com:acme/site.git');
  const added: string[] = [];

  const cloneOf = cloneWith(cloneDirectory, clone, async (path) => {
    added.push(path);
  });

  const first = await cloneOf('github.com/acme/site');
  const second = await cloneOf('github.com/acme/site');

  expect(first).toBe(join(cloneDirectory, 'site'));
  expect(second).toBe(join(cloneDirectory, 'site-2'));
  expect(added).toEqual([first, second]);
});

test('a clone of another repository, or an address Visor refuses, leaves nothing behind', async () => {
  const { cloneFolder: cloneDirectory, clone } = await localHost('git@github.com:acme/other.git');
  const cloneOf = cloneWith(cloneDirectory, clone);

  await expect(cloneOf('github.com/acme/site')).rejects.toThrow("isn't github.com/acme/site");
  await expect(cloneOf('github.com/-acme/site')).rejects.toThrow("isn't an address Visor clones");
  expect(await readdir(cloneDirectory)).toEqual([]);
});

test('a directory that was there first, in any case, is never cloned into or removed', async () => {
  const { cloneFolder: cloneDirectory } = await localHost('git@github.com:acme/site.git');
  const own = join(cloneDirectory, 'Site');
  const used: string[] = [];

  await mkdir(own);
  await Bun.write(join(own, 'notes.txt'), 'mine\n');

  const failing: CloneRepository = async (_address, target) => {
    used.push(target);

    throw new Error('fatal: could not read from remote');
  };

  await expect(cloneWith(cloneDirectory, failing)('github.com/acme/site')).rejects.toThrow();
  expect(await Bun.file(join(own, 'notes.txt')).text()).toBe('mine\n');
  expect(used).not.toContain(own);
  expect((await readdir(cloneDirectory)).sort()).toEqual(['Site']);
});

test('two runs that need one repository at once get one clone and one project', async () => {
  const { cloneFolder: cloneDirectory, clone } = await localHost('git@github.com:acme/site.git');
  const added: string[] = [];

  const cloneOf = cloneWith(cloneDirectory, clone, async (path) => {
    added.push(path);
  });

  const [first, second] = await Promise.all([
    cloneOf('github.com/acme/site'),
    cloneOf('github.com/acme/site'),
  ]);

  expect(second).toBe(first);
  expect(added).toEqual([first]);
  expect(await readdir(cloneDirectory)).toEqual(['site']);
});

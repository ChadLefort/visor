import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type CloneRepository, createCloner, repositoryAddress } from './clone';

const cleanup: string[] = [];

afterEach(async () => {
  for (const folder of cleanup.splice(0)) await rm(folder, { recursive: true, force: true });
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
  ])
    expect(repositoryAddress(identity)).toBeUndefined();
});

const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
};

// A local bare repository standing for the host, cloned with `origin` set as the host's would be.
const localHost = async (origin: string) => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'visor-clone-')));
  const source = join(folder, 'source');
  const bare = join(folder, 'bare.git');

  cleanup.push(folder);
  Bun.spawnSync(['mkdir', '-p', source, join(folder, 'clones')]);
  git(source, 'init', '-q', '-b', 'main');
  git(source, 'commit', '-q', '--allow-empty', '-m', 'Start');
  git(folder, 'clone', '-q', '--bare', source, bare);

  const clone: CloneRepository = async (_address, target) => {
    git(folder, 'clone', '-q', bare, target);
    git(target, 'remote', 'set-url', 'origin', origin);
  };

  return { folder, cloneFolder: join(folder, 'clones'), clone };
};

// The temp folder stands for the owner's home, as the application fixture's does.
const RULES = { home: await realpath(tmpdir()), profile: '/nonexistent-profile' };

const cloneWith =
  (
    cloneFolder: string,
    clone: CloneRepository,
    addProject: (path: string) => Promise<unknown> = async () => undefined,
    cloneInto = createCloner(),
  ) =>
  (identity: string) =>
    cloneInto({ identity, cloneFolder, rules: RULES, clone, addProject });

test('a clone lands in a new folder of the clone folder and becomes a project', async () => {
  const { cloneFolder, clone } = await localHost('git@github.com:acme/site.git');
  const added: string[] = [];

  const cloneOf = cloneWith(cloneFolder, clone, async (path) => {
    added.push(path);
  });

  const first = await cloneOf('github.com/acme/site');
  const second = await cloneOf('github.com/acme/site');

  expect(first).toBe(join(cloneFolder, 'site'));
  expect(second).toBe(join(cloneFolder, 'site-2'));
  expect(added).toEqual([first, second]);
});

test('a clone of another repository, or an address Visor refuses, leaves nothing behind', async () => {
  const { cloneFolder, clone } = await localHost('git@github.com:acme/other.git');
  const cloneOf = cloneWith(cloneFolder, clone);

  await expect(cloneOf('github.com/acme/site')).rejects.toThrow("isn't github.com/acme/site");
  await expect(cloneOf('github.com/-acme/site')).rejects.toThrow("isn't an address Visor clones");
  expect(await readdir(cloneFolder)).toEqual([]);
});

test('a folder that was there first, in any case, is never cloned into or removed', async () => {
  const { cloneFolder } = await localHost('git@github.com:acme/site.git');
  const own = join(cloneFolder, 'Site');
  const used: string[] = [];

  await mkdir(own);
  await Bun.write(join(own, 'notes.txt'), 'mine\n');

  // The clone fails, as Git does when it can't clone, after the folder was made for it.
  const failing: CloneRepository = async (_address, target) => {
    used.push(target);

    throw new Error('fatal: could not read from remote');
  };

  await expect(cloneWith(cloneFolder, failing)('github.com/acme/site')).rejects.toThrow();
  expect(await Bun.file(join(own, 'notes.txt')).text()).toBe('mine\n');
  expect(used).not.toContain(own);
  expect((await readdir(cloneFolder)).sort()).toEqual(['Site']);
});

test('two runs that need one repository at once get one clone and one project', async () => {
  const { cloneFolder, clone } = await localHost('git@github.com:acme/site.git');
  const added: string[] = [];

  const cloneOf = cloneWith(cloneFolder, clone, async (path) => {
    added.push(path);
  });

  const [first, second] = await Promise.all([
    cloneOf('github.com/acme/site'),
    cloneOf('github.com/acme/site'),
  ]);

  expect(second).toBe(first);
  expect(added).toEqual([first]);
  expect(await readdir(cloneFolder)).toEqual(['site']);
});

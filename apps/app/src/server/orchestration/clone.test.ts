import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { cloneInto, type CloneRepository, repositoryAddress } from './clone';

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

test('a clone lands in a new folder of the clone folder and becomes a project', async () => {
  const { cloneFolder, clone } = await localHost('git@github.com:acme/site.git');
  const added: string[] = [];

  const add = async (path: string) => {
    added.push(path);
  };

  const first = await cloneInto({
    identity: 'github.com/acme/site',
    cloneFolder,
    rules: RULES,
    clone,
    addProject: add,
  });

  const second = await cloneInto({
    identity: 'github.com/acme/site',
    cloneFolder,
    rules: RULES,
    clone,
    addProject: add,
  });

  expect(first).toBe(join(cloneFolder, 'site'));
  expect(second).toBe(join(cloneFolder, 'site-2'));
  expect(added).toEqual([first, second]);
});

test('a clone of another repository, or an address Visor refuses, leaves nothing behind', async () => {
  const { cloneFolder, clone } = await localHost('git@github.com:acme/other.git');
  const add = async () => undefined;

  await expect(
    cloneInto({
      identity: 'github.com/acme/site',
      cloneFolder,
      rules: RULES,
      clone,
      addProject: add,
    }),
  ).rejects.toThrow("isn't github.com/acme/site");
  await expect(
    cloneInto({
      identity: 'github.com/-acme/site',
      cloneFolder,
      rules: RULES,
      clone,
      addProject: add,
    }),
  ).rejects.toThrow("isn't an address Visor clones");
  expect(await readdir(cloneFolder)).toEqual([]);
});

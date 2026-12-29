import { afterEach, expect, it } from 'bun:test';
import {
  appendFile,
  chmod,
  lstat,
  mkdir,
  readFile,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt, makeRepo, removeRepos, setGitIdentity, writeIn } from '~/server/git/repo.fixture';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSerial } from '~/server/runtime/serialize';
import type { Guest } from '~/server/vm-visors/guest';

import { GivenProjectFilesSchema, MOST_BYTES } from './given-files';
import { createProjectFiles } from './giving';
import { createProjectFilesInVm, givenPaths } from './in-vm';

setGitIdentity();

const SECRET = 'TOKEN=made-up-value\n';
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();

  await removeRepos();
});

const oneAtATime = createSerial();

const asVm = async <T>(folder: string, copy: boolean, work: () => Promise<T>) => {
  const { VISOR_VM_FOLDER, VISOR_VM_COPY } = process.env;

  Object.assign(process.env, { VISOR_VM_FOLDER: folder, VISOR_VM_COPY: copy ? '1' : '0' });

  try {
    return await work();
  } finally {
    for (const [name, value] of Object.entries({ VISOR_VM_FOLDER, VISOR_VM_COPY })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
};

const setUp = async ({ copy = true } = {}) => {
  const { root, path: here } = await makeRepo({ '.gitignore': '.env*\nlocal/\n.worktrees/\n' });
  const there = join(root, 'vm');

  gitAt(root, 'clone', '-q', here, there);

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') },
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(() => app.close());
  await seedProjects(app, [here]);

  const take = createProjectFilesInVm({});
  const vm = { answers: true, puts: 0 };

  const guest: Guest = {
    exited: new Promise<never>(() => {}),
    close: () => {},
    request: async (_path, init) => {
      if (!vm.answers) return Response.json({ error: 'Not now.' }, { status: 503 });

      vm.puts++;

      const given = GivenProjectFilesSchema.parse(await new Response(init?.body).json());

      return oneAtATime(() =>
        asVm(there, copy, async () => Response.json(await take({ ...given, project: there }))),
      );
    },
  };

  const files = createProjectFiles({ late: app.pins });

  return {
    app,
    files,
    here,
    there,
    vm,
    pick: async (...picked: string[]) => {
      await app.projects.setUpProject({ path: here, files: picked });
    },
    give: async () => {
      await files.give(here, guest, here);

      return files.read(here, here);
    },
    follow: () => {
      const stop = files.follow(here, guest);

      cleanup.push(async () => stop());

      return stop;
    },
    worktree: (name: string) => {
      const path = join(there, '.worktrees', name);

      gitAt(there, 'worktree', 'add', '-q', '-b', name, path);

      return path;
    },
  };
};

const text = (...path: string[]) => readFile(join(...path), 'utf8');

const isGone = (...path: string[]) =>
  lstat(join(...path)).then(
    () => false,
    () => true,
  );

it('offers what Git ignores, with production names unticked and caches left out', async () => {
  const { app, here } = await setUp();

  await writeIn(
    here,
    '.gitignore',
    '.env*\nlocal/\nnode_modules/\ndist/\n*.log\nlinks/\npython/\n',
  );

  for (const file of [
    '.env',
    '.env.production',
    'apps/api/.env.local',
    'local/prod/keys.json',
    'local/products.json',
    'local/config/liveKeys.json',
    'node_modules/left-pad/index.js',
    'local/node_modules/left-pad/.env',
    'dist/index.js',
    'local/debug.log',
    'python/pyvenv.cfg',
    'python/lib.py',
  ]) {
    await writeIn(here, file, SECRET);
  }

  await mkdir(join(here, 'links'));
  await symlink('../.env', join(here, 'links/inside'));
  await symlink('/etc/hosts', join(here, 'links/outside'));
  await symlink('../.git/config', join(here, 'links/git'));
  await writeIn(here, 'local/huge.bin', '');
  await truncate(join(here, 'local/huge.bin'), MOST_BYTES + 1);
  await Bun.spawn(['mkfifo', join(here, 'local/pipe')]).exited;

  const { files } = await app.projects.readProjectFiles({ path: here });

  expect(Object.fromEntries(files.map(({ path, picked }) => [path, picked]))).toEqual({
    '.env': true,
    '.env.production': false,
    'apps/api/.env.local': true,
    'links/inside': true,
    'local/config/liveKeys.json': false,
    'local/prod/keys.json': false,
    'local/products.json': true,
  });
});

it('keeps the choice, refuses paths outside it, and lists what was added since unticked', async () => {
  const { app, here, pick } = await setUp();

  await writeIn(here, '.env', SECRET);
  await pick('.env');
  await writeIn(here, '.env.new', SECRET);
  await writeIn(here, '.env.production', SECRET);

  expect(await app.projects.readProjectFiles({ path: here })).toEqual({
    files: [
      { path: '.env', picked: true },
      { path: '.env.new', picked: false },
      { path: '.env.production', picked: false, production: true },
    ],
  });
  await expect(pick('README.md')).rejects.toThrow('Git doesn’t ignore README.md');
  await expect(app.projects.readProjectFiles({ path: '/elsewhere' })).rejects.toThrow('no longer');
});

it('gives the picked files to the copy and the worktrees in it', async () => {
  const { here, there, pick, give, worktree } = await setUp();
  const ticket = worktree('PROJ-1');

  await writeIn(here, '.env', SECRET);
  await writeIn(here, 'local/run', SECRET);
  await chmod(join(here, 'local/run'), 0o755);
  await writeIn(here, '.env.production', SECRET);
  await pick('.env', 'local/run');

  expect(await give()).toEqual({ kept: [] });

  for (const root of [there, ticket]) {
    expect(await text(root, '.env')).toBe(SECRET);
    expect((await stat(join(root, 'local/run'))).mode & 0o777).toBe(0o700);
    expect(await isGone(root, '.env.production')).toBe(true);
  }

  expect((await stat(join(there, '.env'))).mode & 0o777).toBe(0o600);
  expect(await givenPaths(there)).toEqual(['.env', 'local/run']);
  expect(gitAt(there, 'status', '--porcelain')).toBe('');
});

it('passes a change on, but never over one made in the VM', async () => {
  const { here, there, pick, give, worktree } = await setUp();
  const ticket = worktree('PROJ-1');

  await writeIn(here, '.env', SECRET);
  await pick('.env');
  await give();
  await writeFile(join(ticket, '.env'), 'MINE=1\n');
  await writeFile(join(here, '.env'), 'NEW=1\n');

  expect((await give()).kept).toEqual([{ path: '.env', worktree: 'PROJ-1' }]);
  expect(await text(there, '.env')).toBe('NEW=1\n');
  expect(await text(ticket, '.env')).toBe('MINE=1\n');

  await writeFile(join(here, '.env'), 'NEWER=1\n');
  expect((await give()).kept).toEqual([{ path: '.env', worktree: 'PROJ-1' }]);
  expect(await text(ticket, '.env')).toBe('MINE=1\n');
});

it('leaves a file the VM had before, or deleted since, as it is', async () => {
  const { here, there, pick, give } = await setUp();

  await writeIn(here, '.env', SECRET);
  await writeIn(here, '.env.test', SECRET);
  await writeIn(there, '.env', 'THEIRS=1\n');
  await pick('.env', '.env.test');

  expect((await give()).kept).toEqual([{ path: '.env' }]);
  expect(await text(there, '.env')).toBe('THEIRS=1\n');

  await rm(join(there, '.env.test'));
  await writeFile(join(here, '.env.test'), 'NEW=1\n');

  expect((await give()).kept).toEqual([{ path: '.env' }, { path: '.env.test' }]);
  expect(await isGone(there, '.env.test')).toBe(true);
});

it('takes a file that was deleted here or unticked out of the VM, unless the VM changed it', async () => {
  const { here, there, pick, give } = await setUp();

  for (const file of ['.env', '.env.a', '.env.b']) await writeIn(here, file, SECRET);

  await pick('.env', '.env.a', '.env.b');
  await give();
  await writeFile(join(there, '.env.b'), 'MINE=1\n');
  await rm(join(here, '.env'));
  await pick('.env');

  expect((await give()).kept).toEqual([{ path: '.env.b' }]);
  expect(await isGone(there, '.env')).toBe(true);
  expect(await isGone(there, '.env.a')).toBe(true);
  expect(await text(there, '.env.b')).toBe('MINE=1\n');
});

it('never writes or reads through a link in the VM', async () => {
  const { here, there, pick, give, files, follow } = await setUp();
  const outside = join(there, '..', 'outside');

  await mkdir(outside);
  await writeFile(join(outside, 'target'), 'OUTSIDE=1\n');
  await symlink(join(outside, 'target'), join(there, '.env'));
  await symlink(outside, join(there, 'local'));
  await writeIn(here, '.env', SECRET);
  await writeIn(here, 'local/target', SECRET);
  await pick('.env', 'local/target');

  expect((await give()).kept).toEqual([{ path: '.env' }, { path: 'local/target' }]);
  expect(await text(outside, 'target')).toBe('OUTSIDE=1\n');

  follow();
  await expect(files.keepFromVm(here, here, { path: '.env' })).rejects.toThrow('link');
  expect((await files.keepMine(here, here, { path: '.env' })).kept).toHaveLength(2);
  expect(await text(outside, 'target')).toBe('OUTSIDE=1\n');
});

it('leaves out a link that leaves the project and files that are too large, and keeps their copies', async () => {
  const { here, there, pick, give } = await setUp();

  for (const file of ['.env', '.env.large']) await writeIn(here, file, SECRET);

  await pick('.env', '.env.large');
  await give();
  await rm(join(here, '.env'));
  await symlink('/etc/hosts', join(here, '.env'));
  await truncate(join(here, '.env.large'), MOST_BYTES + 1);

  expect(await give()).toEqual({ kept: [] });
  expect(await text(there, '.env')).toBe(SECRET);
  expect(await text(there, '.env.large')).toBe(SECRET);
});

it('follows a change here by itself while the VM is connected, and stops after', async () => {
  const { here, there, pick, follow, vm } = await setUp();

  await writeIn(here, '.env', SECRET);
  await pick('.env');

  const stop = follow();

  await eventually(async () => !(await isGone(there, '.env')));
  await appendFile(join(here, '.env'), 'NEW=1\n');
  await eventually(async () => (await text(there, '.env')) === `${SECRET}NEW=1\n`);

  stop();

  const { puts } = vm;

  await appendFile(join(here, '.env'), 'LATE=1\n');
  // oxlint-disable-next-line visor/test-sleeps -- proves a stopped VM is given nothing more, and no event marks an absence
  await Bun.sleep(600);
  expect(vm.puts).toBe(puts);
});

const changedInBoth = async () => {
  const set = await setUp();
  const { files, here, pick, give, follow, worktree } = set;
  const ticket = worktree('PROJ-1');

  await writeIn(here, '.env', SECRET);
  await chmod(join(here, '.env'), 0o640);
  await pick('.env');
  await expect(files.keepFromVm(here, here, { path: '.env' })).rejects.toThrow('isn’t running');
  follow();
  await eventually(async () => !(await isGone(ticket, '.env')));
  await writeFile(join(ticket, '.env'), 'THEIRS=1\n');
  await writeFile(join(here, '.env'), 'MINE=1\n');
  expect((await give()).kept).toEqual([IN_TICKET]);

  return { ...set, ticket };
};

const IN_TICKET = { path: '.env', worktree: 'PROJ-1' };

it('uses the VM’s version here only when asked, and only of a file that was picked', async () => {
  const { files, here, there, ticket } = await changedInBoth();

  await writeFile(join(there, '.env.other'), 'OTHER=1\n');
  expect(await files.both(here, here, IN_TICKET)).toEqual({
    mine: 'MINE=1\n',
    theirs: 'THEIRS=1\n',
  });
  expect(await files.keepFromVm(here, here, IN_TICKET)).toEqual({ kept: [] });

  for (const root of [here, there, ticket]) expect(await text(root, '.env')).toBe('THEIRS=1\n');

  expect((await stat(join(here, '.env'))).mode & 0o777).toBe(0o640);
  await expect(files.keepFromVm(here, here, { path: '.env.other' })).rejects.toThrow(
    'isn’t one of',
  );
  expect(await isGone(here, '.env.other')).toBe(true);
});

it('puts my version over the VM’s when asked, and then follows changes here again', async () => {
  const { files, here, ticket } = await changedInBoth();

  expect(await files.keepMine(here, here, IN_TICKET)).toEqual({ kept: [] });
  expect(await text(ticket, '.env')).toBe('MINE=1\n');
  await writeFile(join(here, '.env'), 'NEWER=1\n');
  await eventually(async () => (await text(ticket, '.env')) === 'NEWER=1\n');
});

it('says a failed copy failed, without anything from the files', async () => {
  const { here, pick, give, vm } = await setUp();

  await writeIn(here, '.env', SECRET);
  await pick('.env');
  vm.answers = false;

  const error = await give().catch(String);

  expect(error).toContain('Not now.');
  expect(error).not.toContain('made-up-value');
});

it('writes nothing in a VM that shares the project’s folder', async () => {
  const { here, there, pick, give } = await setUp({ copy: false });

  await writeIn(here, '.env', SECRET);
  await pick('.env');
  await give();
  expect(await isGone(there, '.env')).toBe(true);
});

import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { defaultWorktreeDirectory } from '@visor/shared/projects/projects';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { runKey, SplitDoc } from '~/server/orchestration/documents';
import { createProjectFilesInVm } from '~/server/project-files/in-vm';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, requireItem, WorkspaceDoc } from '~/server/workflow/documents';

import { createWorkspaces } from './managed';
import { managedCli, ManagedError } from './managed-cli';
import type { ManagedCli } from './managed-cli';

const directories: string[] = [];
const apps: Application[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
    env: process.env,
  });

const repository = async (name: string, parent: string) => {
  const path = join(parent, name);

  await mkdir(path);
  await writeFile(join(path, 'README.md'), `${name}\n`);
  git(path, 'init', '-q', '-b', 'main');
  git(path, 'add', 'README.md');
  git(path, 'commit', '-qm', 'init');

  return path;
};

const fakeCli = () => {
  const calls: string[] = [];

  const cli: ManagedCli = {
    services: async () =>
      ['web', 'api'].map((id) => ({ id, kind: 'client', dependencies: [], setupFiles: [] })),
    prepare: async ({ root, name, branch }) => {
      calls.push(`prepare ${name}`);

      return { workspace: join(root, name), branch, baseCommit: 'abc123' };
    },
    start: async () => ({ services: [] }),
    status: async () => ({ running: false, services: [], phone: [] }),
    phone: async (_workspace, service) => ({
      service,
      port: 3100,
      urls: ['http://10.0.1.2:3100'],
    }),
    stop: async (workspace) => {
      if (!(await isDirectory(workspace))) {
        throw new ManagedError(`git rev-parse failed in ${workspace}`);
      }

      calls.push(`stop ${workspace}`);

      return { stopped: 0 };
    },
    remove: async (workspace) => {
      calls.push(`remove ${workspace}`);

      return { removed: true };
    },
  };

  return { cli, calls };
};

const isDirectory = (path: string) =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

const openApp = async (parent: string, cli: ManagedCli) => {
  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [parent] },
    database: join(parent, 'profile', 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    managedCli: () => cli,
  });

  directories.push(parent);
  apps.push(app);

  const ticket = async (
    key: string,
    workspace?: {
      sourceRepo: string;
      workspace: string;
      branch?: string;
      services?: string[];
      mode?: WorkspaceRuntime;
    },
    workspaceRuntime: WorkspaceRuntime = 'host',
  ) => {
    await app.jira.createTicket({
      key,
      summary: `Ticket ${key}`,
      description: '',
      workspaceRuntime,
    });

    const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
      key
    ];

    if (!id) throw new Error(`Missing ${key}.`);

    if (workspace) {
      await app.harness.commit(async (tx) => {
        Object.assign(await tx.doc(WorkspaceDoc, id), workspace);
      }, BACKGROUND_CONTEXT);
    }

    return id;
  };

  return { app, config, ticket };
};

test('a branch another listed item has checked out is refused until that item is removed', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktree-holder-')));
  const site = await repository('site', parent);
  const directory = join(defaultWorktreeDirectory(site), 'PROJ-1-fix-header');
  const { cli, calls } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);

  git(site, 'worktree', 'add', '-q', '-b', 'PROJ-1-fix-header', directory);
  await ticket('PROJ-1', { sourceRepo: site, workspace: directory, branch: 'PROJ-1-fix-header' });

  const second = await ticket('PROJ-2');

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
  });

  const prepare = () =>
    workspaces.prepare(
      second,
      { key: 'PROJ-2', sourceRepo: site, branch: 'PROJ-1-fix-header', services: [] },
      () => {},
      BACKGROUND_CONTEXT,
    );

  await expect(prepare()).rejects.toThrow(
    new ManagedError(
      'PROJ-1 already has PROJ-1-fix-header checked out in its worktree. Pick another branch, or remove PROJ-1 first.',
    ),
  );
  expect(calls).toEqual([]);

  await app.chats.remove('PROJ-1');

  expect((await prepare()).workspace).toBe(directory);
  expect(calls).toEqual(['prepare PROJ-1-fix-header']);

  expect(git(directory, 'config', '--worktree', 'core.hooksPath').stdout.toString()).toContain(
    'visor-hooks',
  );
  expect(git(site, 'config', 'core.hooksPath').exitCode).toBe(1);
});

test('a worktree deleted from outside Visor is made again instead of reused', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-deleted-'));
  const site = await repository('site', parent);
  const gone = join(defaultWorktreeDirectory(site), 'PROJ-1-fix-header-2');
  const fake = fakeCli();
  const { calls } = fake;
  const hosts: (string | undefined)[] = [];

  const cli: ManagedCli = {
    ...fake.cli,
    prepare: async (input) => {
      git(site, 'worktree', 'add', '-q', '-b', input.branch, join(input.root, input.name));
      hosts.push(input.host);

      return fake.cli.prepare(input);
    },
  };

  const { app, config, ticket } = await openApp(parent, cli);
  const owner = await ticket('PROJ-1', { sourceRepo: site, workspace: gone, branch: 'PROJ-1-old' });

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
  });

  const prepared = await workspaces.prepare(
    owner,
    { key: 'PROJ-1', sourceRepo: site, branch: 'PROJ-1-fix-header', services: [] },
    () => {},
    BACKGROUND_CONTEXT,
  );

  expect(prepared).toMatchObject({
    workspace: join(defaultWorktreeDirectory(site), 'PROJ-1-fix-header'),
    branch: 'PROJ-1-fix-header',
  });
  expect(calls).toEqual(['prepare PROJ-1-fix-header']);
  expect(hosts).toEqual(['proj-1']);
});

test('a worktree another chat holds is refused by the chat’s title', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktree-chat-holder-')));
  const site = await repository('site', parent);
  const directory = join(parent, 'shared');
  const { cli } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);

  git(site, 'worktree', 'add', '-q', '-b', 'PROJ-1-brand', directory);

  const holder = await ticket('PROJ-1', {
    sourceRepo: site,
    workspace: directory,
    branch: 'PROJ-1-brand',
  });

  await app.harness.commit(async (tx) => {
    Object.assign(await requireItem(tx, holder), { kind: 'chat', summary: 'Brand the header' });
  }, BACKGROUND_CONTEXT);

  const owner = await ticket('PROJ-2');

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
  });

  await expect(
    workspaces.prepare(
      owner,
      { key: 'PROJ-2', sourceRepo: site, branch: 'PROJ-1-brand', services: [] },
      () => {},
      BACKGROUND_CONTEXT,
    ),
  ).rejects.toThrow(
    'the chat “Brand the header” already has PROJ-1-brand checked out in its worktree. Pick another branch, or remove the chat “Brand the header” first.',
  );
});

test('a conversation that started in a worktree stays there when it asks for a branch nothing has', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktree-stay-')));
  const site = await repository('site', parent);
  const started = join(parent, 'started');
  const { cli, calls } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);

  git(site, 'worktree', 'add', '-q', '-b', 'start-the-stack-1a5b', started);

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
    vmFolder: site,
  });

  const prepared = await workspaces.prepare(
    await ticket('PROJ-1'),
    {
      key: 'PROJ-1',
      sourceRepo: site,
      branch: 'start-the-stack',
      startedOn: 'start-the-stack-1a5b',
      services: [],
    },
    () => {},
    BACKGROUND_CONTEXT,
  );

  expect(prepared).toMatchObject({ workspace: started, branch: 'start-the-stack-1a5b' });
  expect(calls).toEqual(['prepare started']);
});

test('a worktree goes inside the copy in a VM that has one, and beside a folder that is shared', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktree-vm-')));
  const site = await repository('site', parent);
  const fake = fakeCli();

  const cli: ManagedCli = {
    ...fake.cli,
    prepare: async (input) => {
      git(site, 'worktree', 'add', '-q', '-b', input.branch, join(input.root, input.name));

      return fake.cli.prepare(input);
    },
  };

  const { app, config, ticket } = await openApp(parent, cli);

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
    vmFolder: site,
  });

  const prepared = async (key: string, copy: string) => {
    process.env.VISOR_VM_FOLDER = site;
    process.env.VISOR_VM_COPY = copy;

    try {
      const { workspace } = await workspaces.prepare(
        await ticket(key),
        { key, sourceRepo: site, branch: `${key}-fix`, services: [] },
        () => {},
        BACKGROUND_CONTEXT,
      );

      return workspace;
    } finally {
      delete process.env.VISOR_VM_FOLDER;
      delete process.env.VISOR_VM_COPY;
    }
  };

  expect(await prepared('PROJ-1', '1')).toBe(join(site, '.worktrees', 'PROJ-1-fix'));
  expect(await prepared('PROJ-2', '0')).toBe(join(`${site}.worktrees`, 'PROJ-2-fix'));
});

test('a new worktree in a VM’s copy starts from the branch that was sent with the project’s files', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktree-copy-')));
  const site = await repository('site', parent);
  const fake = fakeCli();
  const asked: Parameters<ManagedCli['prepare']>[0][] = [];

  const cli: ManagedCli = {
    ...fake.cli,
    prepare: async (input) => {
      git(site, 'worktree', 'add', '-q', '-b', input.branch, join(input.root, input.name));
      asked.push(input);

      return fake.cli.prepare(input);
    },
  };

  const { app, config, ticket } = await openApp(parent, cli);

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => ({ ...config, managedSetupFiles: ['.env.local'] }),
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
    vmFolder: site,
  });

  process.env.VISOR_VM_FOLDER = site;
  process.env.VISOR_VM_COPY = '1';

  try {
    const prepare = async (key: string) => {
      const owner = await ticket(key);

      await workspaces.prepare(
        owner,
        { key, sourceRepo: site, branch: `${key}-fix`, services: [] },
        () => {},
        BACKGROUND_CONTEXT,
      );

      return owner;
    };

    await prepare('PROJ-1');
    expect(asked[0]).toMatchObject({ setupFiles: ['.env.local'] });
    expect(asked[0]?.base).toBeUndefined();

    git(site, 'update-ref', 'refs/remotes/origin/main', 'main');
    await createProjectFilesInVm({})({
      project: site,
      files: [{ path: '.env', contents: Buffer.from('KEY=1').toString('base64') }],
      unsent: [],
    });

    await prepare('PROJ-2');

    expect(asked[1]).toMatchObject({ base: 'origin/main', setupFiles: ['.env.local', '.env'] });
  } finally {
    delete process.env.VISOR_VM_FOLDER;
    delete process.env.VISOR_VM_COPY;
  }
});

test('a branch checked out in a worktree of another name moves the conversation there', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktree-move-')));
  const site = await repository('site', parent);
  const current = join(parent, 'current');
  const elsewhere = join(parent, 'PROJ-1-student-site');
  const fake = fakeCli();
  const { calls } = fake;
  const hosts: (string | undefined)[] = [];

  const cli: ManagedCli = {
    ...fake.cli,
    prepare: async (input) => {
      hosts.push(input.host);

      return fake.cli.prepare(input);
    },
  };

  const { app, config, ticket } = await openApp(parent, cli);

  git(site, 'worktree', 'add', '-q', '-b', 'PROJ-1-current', current);
  git(site, 'worktree', 'add', '-q', '-b', 'PROJ-1-brand', elsewhere);

  const owner = await ticket('PROJ-1', {
    sourceRepo: site,
    workspace: current,
    branch: 'PROJ-1-current',
    services: ['web'],
  });

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => cli,
  });

  const prepare = (branch: string) =>
    workspaces.prepare(
      owner,
      { key: 'PROJ-1', sourceRepo: site, branch, services: [] },
      () => {},
      BACKGROUND_CONTEXT,
    );

  expect(await prepare('PROJ-1-brand')).toMatchObject({
    workspace: elsewhere,
    branch: 'PROJ-1-brand',
  });
  expect(calls).toEqual([`stop ${current}`, 'prepare PROJ-1-student-site']);
  expect(hosts).toEqual([undefined]);

  expect((await prepare('PROJ-1-brand')).workspace).toBe(elsewhere);
  expect(calls).toHaveLength(2);
});

test("a project's own worktree directory takes the place of the default one", async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-project-worktrees-')));
  const site = await repository('site', parent);
  const own = join(parent, 'site-worktrees');
  const { cli } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);
  const owner = await ticket('PROJ-3');

  await app.projects.addProject({ path: site });
  await app.projects.editProject({
    path: site,
    name: 'site',
    color: 'default',
    icon: 'auto',
    worktreeFolder: own,
  });

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      prepare: async (input) => {
        git(site, 'worktree', 'add', '-q', '-b', input.branch, join(input.root, input.name));

        return cli.prepare(input);
      },
    }),
  });

  const prepared = await workspaces.prepare(
    owner,
    { key: 'PROJ-3', sourceRepo: site, branch: 'PROJ-3-own-folder', services: [] },
    () => {},
    BACKGROUND_CONTEXT,
  );

  expect(prepared.workspace).toBe(join(own, 'PROJ-3-own-folder'));
});

test('names worktrees after their branch and never borrows another repository’s directory', async () => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktrees-')));
  const root = join(parent, 'worktrees');
  const site = await repository('site', parent);
  const api = await repository('api', parent);
  const { cli, calls } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);

  for (const [path, name] of [
    [site, 'site'],
    [api, 'api'],
  ] as const) {
    await app.projects.addProject({ path });
    await app.projects.editProject({
      path,
      name,
      color: 'default',
      icon: 'auto',
      worktreeFolder: root,
    });
  }

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      prepare: async (input) => {
        const path = join(input.root, input.name);

        if (!(await isDirectory(path))) {
          git(input.sourceRepo, 'worktree', 'add', '-q', '-b', input.branch, path);
        }

        return cli.prepare(input);
      },
    }),
  });

  const prepare = async (key: string, sourceRepo: string, branch: string) =>
    workspaces.prepare(
      await ticket(key),
      { key, sourceRepo, branch, services: [] },
      () => {},
      BACKGROUND_CONTEXT,
    );

  git(site, 'worktree', 'add', '-q', '-b', 'PROJ-1-fix-header', join(root, 'PROJ-1-fix-header'));
  await mkdir(join(root, 'notes'));

  await prepare('PROJ-1', site, 'PROJ-1-fix-header');
  await prepare('PROJ-2', api, 'PROJ-1-fix-header');
  await prepare('PROJ-3', site, 'notes');

  expect(calls).toEqual([
    'prepare PROJ-1-fix-header',
    'prepare PROJ-1-fix-header-2',
    'prepare notes-2',
  ]);
});

test('Remove finishes once the worktree directory of an item with dev servers is gone', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-gone-'));
  const { cli, calls } = fakeCli();
  const { app, ticket } = await openApp(parent, cli);

  await mkdir(join(parent, 'worktrees'));

  const kept = await repository('kept', join(parent, 'worktrees'));

  await ticket('PROJ-1', {
    sourceRepo: parent,
    workspace: join(parent, 'worktrees', 'deleted'),
    services: ['web'],
  });
  await ticket('PROJ-2', { sourceRepo: parent, workspace: kept, services: ['web'] });

  await app.chats.remove('PROJ-1');
  await app.chats.remove('PROJ-2');

  expect(calls).toEqual([`stop ${kept}`]);
  expect((await app.dashboard()).tickets).toEqual([]);
});

test('Remove finishes when a file has taken the place of the worktree directory', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-file-'));
  const { cli, calls } = fakeCli();
  const { app, ticket } = await openApp(parent, cli);
  const replaced = join(parent, 'replaced');

  await writeFile(replaced, '');
  await ticket('PROJ-1', { sourceRepo: parent, workspace: replaced, services: ['web'] });

  await app.chats.remove('PROJ-1');

  expect(calls).toEqual([]);
  expect((await app.dashboard()).tickets).toEqual([]);
});

test('Remove still stops the dev servers when git is cut off before it answers', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-slow-git-'));
  const { cli, calls } = fakeCli();
  const { app, ticket } = await openApp(parent, cli);
  const kept = await repository('kept', parent);
  const bin = join(parent, 'bin');
  const path = process.env.PATH;

  await ticket('PROJ-1', { sourceRepo: parent, workspace: kept, services: ['web'] });
  await mkdir(bin);
  await writeFile(
    join(bin, 'git'),
    `#!/bin/sh\ncase "$*" in *--absolute-git-dir*) kill -TERM $$ ;; esac\nexec '${Bun.which('git')}' "$@"\n`,
  );
  await chmod(join(bin, 'git'), 0o755);
  process.env.PATH = `${bin}:${path}`;

  try {
    await app.chats.remove('PROJ-1');
  } finally {
    process.env.PATH = path;
  }

  expect(calls).toEqual([`stop ${kept}`]);
});

test('a service the project no longer offers is left out, and nothing starts without one', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-services-'));
  const directory = await repository('changed', parent);
  const { cli } = fakeCli();
  const started: string[][] = [];
  const { app, config, ticket } = await openApp(parent, cli);

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      start: async ({ services }) => {
        started.push(services);

        return { services: [] };
      },
    }),
  });

  const at = { sourceRepo: parent, workspace: directory };
  const some = await ticket('PROJ-1', { ...at, services: ['web', 'gone'] });
  const none = await ticket('PROJ-2', { ...at, services: ['gone'] });

  await workspaces.startServices(some, BACKGROUND_CONTEXT);
  expect(await workspaces.startServices(none, BACKGROUND_CONTEXT)).toEqual({
    services: [],
    notes: [],
  });
  expect(started).toEqual([['web']]);
  expect((await app.harness.snapshot(WorkspaceDoc, none, BACKGROUND_CONTEXT))?.services).toEqual(
    [],
  );
});

test('a running service the project stops offering is still there to stop', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-dropped-'));
  const directory = await repository('dropped', parent);
  const { cli } = fakeCli();
  let offered = await cli.services(directory);
  const stopped: string[] = [];
  const { app, config, ticket } = await openApp(parent, cli);

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      services: async () => offered,
      start: async ({ services }) => ({
        services: services.map((service) => ({
          service,
          port: 4400,
          local: 'http://127.0.0.1:4400',
          origin: 'http://127.0.0.1:4400',
        })),
      }),
      stop: async (workspace) => {
        stopped.push(workspace);

        return { stopped: 1 };
      },
    }),
  });

  const id = await ticket('PROJ-1', {
    sourceRepo: parent,
    workspace: directory,
    services: ['web'],
  });

  await workspaces.startServices(id, BACKGROUND_CONTEXT);
  offered = [];
  await workspaces.startServices(id, BACKGROUND_CONTEXT);
  expect((await app.conversations.snapshot('PROJ-1')).ticket.services).toHaveLength(1);

  await workspaces.stop(id, BACKGROUND_CONTEXT);
  expect(stopped).toEqual([directory]);
  expect((await app.conversations.snapshot('PROJ-1')).ticket.services).toBeUndefined();
});

test('closing while dev servers start waits for them, then stops them', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-worktree-closing-'));
  const directory = await repository('starting', parent);
  const { cli, calls } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);
  const launched = Promise.withResolvers<{ services: [] }>();
  const entered = Promise.withResolvers<void>();
  const events: string[] = [];

  const owner = await ticket('PROJ-1', {
    sourceRepo: parent,
    workspace: directory,
    services: ['web'],
  });

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => {
      events.push('read');

      return app.harness;
    },
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      start: () => {
        events.push('start');
        entered.resolve();

        return launched.promise;
      },
    }),
  });

  const starting = workspaces.startServices(owner, BACKGROUND_CONTEXT);

  await entered.promise;

  const closing = workspaces.close();

  events.push('released');
  launched.resolve({ services: [] });
  await Promise.all([starting, closing]);

  // oxlint-disable-next-line visor/comments -- stop reads the harness before its first await
  // Stopping reads the workspace as soon as it's asked, so a close that didn't wait reads it here.
  expect(events.slice(events.indexOf('start'), events.indexOf('released') + 1)).toEqual([
    'start',
    'released',
  ]);
  expect(calls).toEqual([`stop ${directory}`]);
});

const modeFixture = async (
  mode: WorkspaceRuntime,
  vms: Parameters<typeof createWorkspaces>[0]['vms'] = async () => [],
) => {
  const parent = await mkdtemp(join(tmpdir(), 'pi-workspace-mode-'));
  const site = await repository('site', parent);
  const { cli, calls } = fakeCli();
  const requests: Parameters<ManagedCli['prepare']>[0][] = [];
  const starts: Parameters<ManagedCli['start']>[0][] = [];
  const { app, config, ticket } = await openApp(parent, cli);
  const owner = await ticket('PROJ-1', undefined, mode);
  const directory = join(defaultWorktreeDirectory(site), 'change');

  const workspaces = createWorkspaces({
    vms,
    config,
    settings: async () => ({ ...config, managedPortRange: { min: 4000, max: 4100 } }),
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      services: async () => [{ id: 'web', kind: 'client', dependencies: [], setupFiles: [] }],
      prepare: async (input) => {
        requests.push(input);
        git(site, 'worktree', 'add', '-q', '-b', input.branch, directory);

        return { workspace: directory, branch: input.branch, baseCommit: 'abc123' };
      },
      start: async (input) => {
        starts.push(input);

        return {
          services: input.services.map((service) => ({
            service,
            port: 3001,
            origin: 'http://proj-1.app.example.localhost',
          })),
        };
      },
    }),
  });

  const prepare = (services: string[] = ['web'], id = owner) =>
    workspaces.prepare(
      id,
      {
        key: 'PROJ-1',
        sourceRepo: site,
        branch: 'change',
        services,
      },
      () => {},
      BACKGROUND_CONTEXT,
    );

  return { app, site, owner, workspaces, prepare, requests, starts, calls, folder: directory };
};

test.each(['host', 'vm'] as const)(
  '%s mode is fixed at preparation and controls ports and cleanup',
  async (mode) => {
    const {
      app,
      owner,
      workspaces,
      prepare,
      requests,
      starts,
      calls,
      folder: directory,
    } = await modeFixture(mode);

    await prepare();
    expect(requests[0]?.mode).toBe(mode);
    expect(requests[0]?.host).toBe('proj-1');
    expect((await app.conversations.snapshot('PROJ-1')).ticket.services).toEqual([
      {
        service: 'web',
        kind: 'client',
        origin: 'http://proj-1.app.example.localhost',
        local: 'http://localhost:3001',
      },
    ]);
    expect((await app.harness.snapshot(WorkspaceDoc, owner, BACKGROUND_CONTEXT))?.mode).toBe(mode);
    await app.harness.commit(async (tx) => {
      (await requireItem(tx, owner)).workspaceRuntime = mode === 'host' ? 'vm' : 'host';
    }, BACKGROUND_CONTEXT);
    await prepare();
    expect(requests).toHaveLength(1);
    expect(starts).toHaveLength(2);

    for (const input of starts) {
      expect(input.mode).toBe(mode);
      expect(Object.hasOwn(input, 'host')).toBe(false);
      expect(input.portRange).toEqual({ min: 4000, max: 4100 });
    }

    await workspaces.close();
    expect((await app.conversations.snapshot('PROJ-1')).ticket.services).toBeUndefined();
    expect(calls).toEqual([`stop ${directory}`]);
    await app.chats.remove('PROJ-1');
    expect(calls.at(-1)).toBe(`${mode === 'host' ? 'stop' : 'remove'} ${directory}`);
  },
);

test('a worktree on this computer skips hooks while a VM shares it, or Visor can’t tell', async () => {
  const listed: Vm[] = [];
  let broken = false;

  const { prepare, folder } = await modeFixture('host', async () => {
    if (broken) throw new Error('devvm didn’t finish in 2 minutes.');

    return listed;
  });

  const passesOn = async () => {
    await prepare([]);

    const directory = git(folder, 'config', 'core.hooksPath').stdout.toString().trim();

    return (await Bun.file(join(directory, 'pre-commit')).text()).includes('own=');
  };

  expect(await passesOn()).toBe(true);

  const vm = { name: 'vm', running: true, network: '', image: '', desktop: false };

  listed.push({ ...vm, folder: dirname(await realpath(folder)), clone: false });
  expect(await passesOn()).toBe(false);

  listed.pop();
  expect(await passesOn()).toBe(true);

  broken = true;
  expect(await passesOn()).toBe(false);
});

test("a worktree outside its chat's VM gets a VM of its own", async () => {
  const { app, owner, prepare, requests } = await modeFixture('vm');

  await app.harness.commit(async (tx) => {
    (await requireItem(tx, owner)).vm = '/elsewhere';
  }, BACKGROUND_CONTEXT);
  await prepare();

  expect(requests[0]?.mode).toBe('vm');
  expect(requests[0]).not.toHaveProperty('vm');
  expect((await app.conversations.snapshot('PROJ-1')).ticket.vm).toBeUndefined();
});

test("a part of a ticket in a VM that can't see the part's worktree gets a VM of its own", async () => {
  const { app, site, owner, prepare, requests } = await modeFixture('vm');
  const key = runKey('PROJ-1', 'api', false);

  await app.harness.commit(async (tx) => {
    Object.assign(await requireItem(tx, owner), { sourceRepo: site, vm: site });
    (await tx.doc(SplitDoc, owner)).runs.push({
      key,
      line: 'api',
      title: 'API part',
      brief: 'Change the API.',
      project: site,
      state: 'working',
    });
  }, BACKGROUND_CONTEXT);
  await app.split.startSplit('PROJ-1');

  const part = async () => (await app.conversations.snapshot(key)).ticket;

  expect(await part()).toMatchObject({ workspaceRuntime: 'vm', vm: site });

  await prepare([], await app.conversations.conversationId(key));

  expect(requests[0]?.mode).toBe('vm');
  expect(requests[0]).not.toHaveProperty('vm');
  expect((await part()).workspaceRuntime).toBe('vm');
  expect((await part()).vm).toBeUndefined();
});

test('Stop leaves a VM running like host services, and Remove deletes one without requested services', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'pi-vm-stop-'));
  const { cli, calls } = fakeCli();
  const { app, ticket } = await openApp(parent, cli);
  const directory = await repository('site', parent);

  await ticket('PROJ-1', { sourceRepo: parent, workspace: directory, services: [], mode: 'vm' });
  await ticket('PROJ-2', {
    sourceRepo: parent,
    workspace: directory,
    services: ['web'],
    mode: 'host',
  });
  await app.conversations.stop('PROJ-1');
  await app.conversations.stop('PROJ-2');
  expect(calls).toEqual([]);
  await app.chats.remove('PROJ-1');
  expect(calls).toEqual([`remove ${directory}`]);
});

test('closing during VM preparation waits, and a failed one removes what it started', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'pi-vm-preparing-'));
  const site = await repository('site', parent);
  const { cli, calls } = fakeCli();
  const { app, config, ticket } = await openApp(parent, cli);
  const owner = await ticket('PROJ-1');
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const directory = join(defaultWorktreeDirectory(site), 'change');

  await app.harness.commit(async (tx) => {
    (await requireItem(tx, owner)).workspaceRuntime = 'vm';
  }, BACKGROUND_CONTEXT);

  const workspaces = createWorkspaces({
    vms: async () => [],
    config,
    settings: async () => config,
    harness: () => app.harness,
    root: () => app.root,
    cliFor: () => ({
      ...cli,
      prepare: async () => {
        await mkdir(directory, { recursive: true });
        entered.resolve();
        await finish.promise;
        throw new Error('install failed');
      },
    }),
  });

  const preparing = workspaces.prepare(
    owner,
    {
      key: 'PROJ-1',
      sourceRepo: site,
      branch: 'change',
      services: [],
    },
    () => {},
    BACKGROUND_CONTEXT,
  );

  const failed = preparing.catch((error: unknown) => error);

  await entered.promise;

  const closing = workspaces.close();

  expect(calls).toEqual([]);
  finish.resolve();
  expect(await failed).toEqual(new Error('install failed'));
  await closing;
  expect(calls).toEqual([`remove ${directory}`]);
  expect(await app.harness.snapshot(WorkspaceDoc, owner, BACKGROUND_CONTEXT)).not.toHaveProperty(
    'workspace',
  );
  await app.chats.remove('PROJ-1');
  expect(calls).toEqual([`remove ${directory}`]);
});

test.each([false, true])(
  'retrying a failed VM prepare on another branch removes both claims (missing directory: %s)',
  async (missing) => {
    const parent = await mkdtemp(join(tmpdir(), 'pi-vm-retry-'));
    const site = await repository('site', parent);
    const { cli, calls } = fakeCli();
    const { app, config, ticket } = await openApp(parent, cli);
    const owner = await ticket('PROJ-1', undefined, 'vm');
    const first = join(defaultWorktreeDirectory(site), 'first');
    const second = join(defaultWorktreeDirectory(site), 'second');

    const workspaces = createWorkspaces({
      vms: async () => [],
      config,
      settings: async () => config,
      harness: () => app.harness,
      root: () => app.root,
      cliFor: () => ({
        ...cli,
        prepare: async ({ root, name, branch }) => {
          calls.push(`prepare ${name}`);

          const workspace = join(root, name);

          if (branch === 'first') {
            if (!missing) await mkdir(workspace, { recursive: true });

            throw new Error('install failed');
          }

          git(site, 'worktree', 'add', '-q', '-b', branch, workspace);

          return { workspace, branch, baseCommit: 'abc123' };
        },
        remove: async (workspace) => {
          const result = await cli.remove(workspace);

          if (!(await isDirectory(workspace))) throw new Error('checkout missing');

          return result;
        },
        start: async () => ({ services: [] }),
      }),
    });

    const prepare = (branch: string) =>
      workspaces.prepare(
        owner,
        { key: 'PROJ-1', sourceRepo: site, branch, services: [] },
        () => {},
        BACKGROUND_CONTEXT,
      );

    await expect(prepare('first')).rejects.toThrow('install failed');
    await prepare('second');
    await workspaces.remove(owner, BACKGROUND_CONTEXT);
    expect(calls).toEqual([
      'prepare first',
      `remove ${first}`,
      'prepare second',
      `remove ${second}`,
    ]);
  },
);

test.each([undefined, 'PROJ-9'])(
  'prepare sends the ticket key of local work linked to %s, and starts leave the name to the CLI',
  async (key) => {
    const { app, owner, prepare, requests, starts } = await modeFixture('host');

    await app.harness.commit(async (tx) => {
      const item = await requireItem(tx, owner);

      item.key = 'task-fixture';

      if (key) item.linkedTicket = { key };
    }, BACKGROUND_CONTEXT);
    await prepare();
    await prepare();

    expect(requests[0]?.host).toBe(key?.toLowerCase());
    expect(starts.map((input) => input.host)).toEqual([undefined, undefined]);
  },
);

test('a ticket linked after preparing sends no new name, so the worktree keeps its own', async () => {
  const { app, owner, prepare, requests, starts } = await modeFixture('host');

  await app.harness.commit(async (tx) => {
    (await requireItem(tx, owner)).key = 'task-fixture';
  }, BACKGROUND_CONTEXT);
  await prepare();
  await app.harness.commit(async (tx) => {
    (await requireItem(tx, owner)).linkedTicket = { key: 'PROJ-9' };
  }, BACKGROUND_CONTEXT);
  await prepare();

  expect(requests).toHaveLength(1);
  expect(starts.map((input) => input.host)).toEqual([undefined, undefined]);
});

test('an unfinished claim in another runtime is removed before preparing in the new one', async () => {
  const { app, owner, prepare, requests, calls, folder: directory } = await modeFixture('host');

  await app.harness.commit(async (tx) => {
    Object.assign(await tx.doc(WorkspaceDoc, owner), {
      sourceRepo: directory,
      workspace: directory,
      mode: 'vm',
    });
  }, BACKGROUND_CONTEXT);
  await prepare();
  expect(calls[0]).toBe(`remove ${directory}`);
  expect(requests[0]?.mode).toBe('host');
});

test('phone records each host client once and clears URLs when services stop or are removed', async () => {
  const { app, owner, workspaces, prepare } = await modeFixture('host');

  await expect(workspaces.phone(owner, 'web-client', BACKGROUND_CONTEXT)).rejects.toThrow(
    'Prepare a host worktree',
  );
  await prepare(['web-client', 'store-client']);

  for (const service of ['web-client', 'store-client', 'web-client']) {
    expect(await workspaces.phone(owner, service, BACKGROUND_CONTEXT)).toEqual({
      service,
      port: 3100,
      urls: ['http://10.0.1.2:3100'],
    });
  }

  expect((await app.conversations.snapshot('PROJ-1')).ticket.phone).toEqual([
    { service: 'store-client', urls: ['http://10.0.1.2:3100'] },
    { service: 'web-client', urls: ['http://10.0.1.2:3100'] },
  ]);
  await workspaces.stop(owner, BACKGROUND_CONTEXT);
  expect((await app.conversations.snapshot('PROJ-1')).ticket.phone).toBeUndefined();
  expect((await app.conversations.snapshot('PROJ-1')).ticket.services).toBeUndefined();
  await prepare(['web-client']);
  await workspaces.phone(owner, 'web-client', BACKGROUND_CONTEXT);
  await workspaces.remove(owner, BACKGROUND_CONTEXT);
  expect((await app.conversations.snapshot('PROJ-1')).ticket.phone).toBeUndefined();
});

const orphanedWorktree = async (parent: string, change: 'moved' | 'removed') => {
  const source = await repository(`source-${change}`, parent);
  const directory = join(parent, 'worktrees', change);

  git(source, 'worktree', 'add', '-q', '-b', change, directory);

  if (change === 'moved') await rename(source, join(parent, 'elsewhere'));
  else await rm(source, { recursive: true, force: true });

  return directory;
};

test('Remove asks nothing of visor for a directory that is gone, plain or cut off from its repository', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-remove-unmanaged-'));
  const { cli, calls } = fakeCli();
  const { app, ticket } = await openApp(parent, cli);
  const plain = join(parent, 'plain');

  await mkdir(plain);

  const workspaces = {
    'PROJ-1': join(parent, 'worktrees', 'deleted'),
    'PROJ-2': plain,
    'PROJ-3': await orphanedWorktree(parent, 'moved'),
    'PROJ-4': await orphanedWorktree(parent, 'removed'),
  };

  for (const [key, workspace] of Object.entries(workspaces)) {
    await ticket(key, { sourceRepo: parent, workspace, services: ['web'] });
    await ticket(`${key}-vm`, { sourceRepo: parent, workspace, services: [], mode: 'vm' });
  }

  for (const key of Object.keys(workspaces)) {
    await app.chats.remove(key);
    await app.chats.remove(`${key}-vm`);
  }

  expect(calls).toEqual([]);
  expect((await app.dashboard()).tickets).toEqual([]);
});

const brokenVisor = async (directory: string, script: string, reply?: object) => {
  const path = join(directory, 'visor');

  if (reply) await writeFile(join(directory, 'reply.json'), JSON.stringify(reply));

  await writeFile(path, `#!/bin/sh\ncat > /dev/null\n${script}\n`);
  await chmod(path, 0o755);

  return path;
};

const refusal = (error: string) => ({ ok: false, error });

test.each([
  ['missing', undefined, undefined, "Visor couldn't run the visor CLI."],
  ['crashing', 'exit 3', undefined, "Visor couldn't run the visor CLI."],
  ['hanging', 'exec tail -f /dev/null', undefined, "The visor CLI didn't answer in time."],
  [
    'refusing',
    'cat "$(dirname "$0")/reply.json"',
    refusal("Couldn't lock the worktree's managed state."),
    "Couldn't lock the worktree's managed state.",
  ],
  [
    'older',
    'cat "$(dirname "$0")/reply.json"',
    refusal(
      'Command failed with exit code 128: git rev-parse --absolute-git-dir\n\nfatal: not a git repository (or any of the parent directories): .git',
    ),
    "The visor CLI couldn't stop them.",
  ],
] as const)(
  'Remove says plainly when a %s visor leaves dev servers running, then goes ahead',
  async (name, script, reply, reason) => {
    const parent = await mkdtemp(join(tmpdir(), 'visor-remove-unstopped-'));

    const executable = script
      ? await brokenVisor(parent, script, reply)
      : join(parent, 'missing-visor');

    const timeout = name === 'hanging' ? { stopTimeout: 200 } : {};
    const { app, ticket } = await openApp(parent, managedCli(executable, timeout));
    const directory = await repository('site', parent);

    await ticket('PROJ-1', { sourceRepo: directory, workspace: directory, services: ['web'] });

    await expect(app.chats.remove('PROJ-1')).rejects.toThrow(
      new ManagedError(
        `Visor couldn't stop the dev servers in ${directory}. ${reason} They may still be running: run visor ports to list them and visor kill with a port to stop one. Try again to remove it anyway.`,
      ),
    );
    expect((await app.dashboard()).tickets.map(({ key }) => key)).toEqual(['PROJ-1']);

    await app.chats.remove('PROJ-1');
    expect((await app.dashboard()).tickets).toEqual([]);
  },
);

test('Remove of a VM that would not go says where to look', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-remove-vm-'));
  const executable = await brokenVisor(parent, 'exit 1');
  const { app, ticket } = await openApp(parent, managedCli(executable));
  const directory = await repository('site', parent);

  await ticket('PROJ-1', { sourceRepo: directory, workspace: directory, services: [], mode: 'vm' });

  await expect(app.chats.remove('PROJ-1')).rejects.toThrow('devvm ls');
  await app.chats.remove('PROJ-1');
  expect((await app.dashboard()).tickets).toEqual([]);
});

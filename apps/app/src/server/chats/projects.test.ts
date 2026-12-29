import { expect, it } from 'bun:test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { SettingsValues } from '@visor/shared/settings/settings';

import {
  parseEditProject,
  ProjectsDoc,
  projectsInVm,
  worktreeDirectoryOf,
} from '~/server/chats/projects';
import { storeLocalTask } from '~/server/local-tasks/local-tasks.fixture';
import { setPin } from '~/server/pins/pins';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

it('persists display metadata without changing the repository, conversation or pin identity', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-project-metadata-')));
  const root = join(directory, 'site');

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  const config = { ...loadConfig({}), database: join(directory, 'profile', 'state.sqlite') };
  const { options } = createFixtureModels();
  let app = await openFixtureApplication({ config, modelOptions: options });

  try {
    await app.projects.addProject({ path: root });
    expect((await app.dashboard()).projects).toEqual([
      { path: root, name: basename(root), color: 'default', icon: 'auto' },
    ]);

    const chat = await app.chats.createChat(
      { content: 'Keep this conversation', folder: root, mode: 'folder' },
      FIXTURE_OWNER,
    );

    const conversation = await app.conversations.conversationId(chat.key);
    const gitConfig = await readFile(join(root, '.git/config'), 'utf8');

    await setPin(app.pins, { pin: { kind: 'project', path: root }, pinned: true });
    await app.projects.editProject({
      path: root,
      name: '  Website  ',
      color: 'blue',
      icon: 'globe',
    });
    await app.projects.addProject({ path: root });
    await app.close();
    app = await openFixtureApplication({ config, modelOptions: options });

    expect((await app.dashboard()).projects).toEqual([
      { path: root, name: 'Website', color: 'blue', icon: 'globe' },
    ]);
    expect((await app.dashboard()).pins).toContainEqual({ kind: 'project', path: root });
    expect(await app.conversations.conversationId(chat.key)).toBe(conversation);
    expect((await app.conversations.snapshot(chat.key)).ticket.repository).toBe(root);
    expect(await readFile(join(root, '.git/config'), 'utf8')).toBe(gitConfig);
    expect(await app.projects.projectIcon('/not-a-project')).toBeUndefined();

    const valid = { path: root, name: 'Website', color: 'blue', icon: 'auto' } as const;
    const edit = async (input: unknown) => app.projects.editProject(parseEditProject(input));

    for (const input of [
      null,
      {},
      { ...valid, name: ' ' },
      { ...valid, name: 'a'.repeat(101) },
      { ...valid, name: 'bad\nname' },
      { ...valid, color: '#fff' },
      { ...valid, icon: 'https://example.com/icon.png' },
      { ...valid, extra: true },
      { ...valid, path: '__proto__' },
      { ...valid, path: '/missing' },
      { ...valid, memoryBudget: 20_100 },
      { ...valid, memoryBudget: 999 },
    ]) {
      await expect(edit(input)).rejects.toThrow();
    }

    expect((await app.dashboard()).projects?.[0]?.name).toBe('Website');

    await edit({ ...valid, memoryBudget: 12_000 });
    expect((await app.dashboard()).projects?.[0]?.memoryBudget).toBe(12_000);
    await edit(valid);
    expect((await app.dashboard()).projects?.[0]).not.toHaveProperty('memoryBudget');

    const vm = dirname(root);

    const runtimeOf = async (choice?: { vm: string | null }) => {
      const { key } = await app.chats.createChat(
        { content: 'Where does this run?', folder: root, mode: 'folder', ...choice },
        FIXTURE_OWNER,
      );

      const { ticket } = await app.conversations.snapshot(key);

      return { runtime: ticket.workspaceRuntime, vm: ticket.vm };
    };

    expect(await runtimeOf()).toEqual({ runtime: 'host', vm: undefined });
    await expect(edit({ ...valid, vm: '/elsewhere' })).rejects.toThrow("can't see");

    await edit({ ...valid, vm });
    expect((await app.dashboard()).projects?.[0]?.vm).toBe(vm);
    expect(await runtimeOf({ vm: null })).toEqual({ runtime: 'host', vm: undefined });
    await expect(runtimeOf({ vm: '/elsewhere' })).rejects.toThrow('doesn’t have this folder');

    const instructions = async () =>
      (await app.harness.snapshot(AgentDoc, conversation, BACKGROUND_CONTEXT))?.instructions;

    expect(await instructions()).not.toContain('Linux VM');
    await expect(app.workspaces.setWorkspaceRuntime(chat.key, 'vm', '/elsewhere')).rejects.toThrow(
      "can't see",
    );
    await app.workspaces.setWorkspaceRuntime(chat.key, 'vm', vm);
    expect(await instructions()).toContain('Linux VM');

    await edit(valid);
    expect((await app.dashboard()).projects?.[0]?.vm).toBe(vm);
    await edit({ ...valid, vm: null });
    expect((await app.dashboard()).projects?.[0]?.vm).toBeNull();

    await app.projects.removeProject({ path: root });
    await expect(app.projects.editProject(valid)).rejects.toThrow('no longer');
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("dashboard projects carry their favicon's version only when they have one", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-project-icon-version-')));
  const [site, docs] = [join(directory, 'site'), join(directory, 'docs')];

  await Promise.all([site, docs].map((root) => Bun.spawn(['git', 'init', '--quiet', root]).exited));
  await mkdir(join(site, 'public'));
  await writeFile(
    join(site, 'public', 'favicon.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM9sAAAAASUVORK5CYII=',
      'base64',
    ),
  );

  const config = { ...loadConfig({}), database: join(directory, 'profile', 'state.sqlite') };
  const app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });

  const versionOf = async (path: string) =>
    (await app.dashboard()).projects?.find((project) => project.path === path)?.iconVersion;

  try {
    await app.projects.addProjects({ paths: [site, docs] });

    const version = await versionOf(site);

    expect(version).toBeString();
    expect(await versionOf(docs)).toBeUndefined();
    expect((await app.projects.projectIcon(site))?.version).toBe(version);

    await app.projects.editProject({ path: site, name: 'site', color: 'default', icon: 'globe' });
    expect(await versionOf(site)).toBe(version);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it('adds any repository directory, typed or picked, and every repository a directory offers', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pi-projects-anywhere-')));
  const elsewhere = join(root, 'deep', 'nested', 'api');
  const directory = join(root, 'development');

  for (const path of [elsewhere, join(directory, 'site'), join(directory, 'docs')]) {
    await mkdir(join(path, '.git'), { recursive: true });
  }

  await mkdir(join(directory, 'notes'));

  const config = { ...loadConfig({}), database: join(root, 'profile', 'state.sqlite') };
  const app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });
  const paths = async () => (await app.dashboard()).projects?.map(({ path }) => path);

  try {
    await app.projects.addProject({ path: `~/${relative(await realpath(tmpdir()), elsewhere)}/` });
    expect(await paths()).toEqual([elsewhere]);

    for (const [path, reason] of [
      ['deep/nested/api', 'full path'],
      [join(root, 'missing'), "doesn't exist"],
      [join(directory, 'notes'), "isn't a Git repository"],
    ] as const) {
      await expect(app.projects.addProject({ path })).rejects.toThrow(reason);
    }

    await writeFile(join(directory, 'site', '.git', 'HEAD'), 'ref: refs/heads/main\n');
    await expect(
      app.projects.addProject({ path: join(directory, 'site', '.git', 'HEAD') }),
    ).rejects.toThrow("isn't a directory");

    expect(await app.projects.findRepositories({ folder: directory })).toEqual([
      { path: join(directory, 'docs'), name: 'docs' },
      { path: join(directory, 'site'), name: 'site' },
    ]);

    expect(await app.projects.findRepositories({ folder: join(directory, 'site') })).toEqual([
      { path: join(directory, 'site'), name: 'site' },
    ]);

    await expect(
      app.projects.addProjects({ paths: [join(directory, 'docs'), join(directory, 'notes')] }),
    ).rejects.toThrow("isn't a Git repository");
    expect(await paths()).toEqual([elsewhere]);

    await app.projects.addProjects({ paths: [join(directory, 'docs'), join(directory, 'site')] });
    expect(await paths()).toEqual([elsewhere, join(directory, 'docs'), join(directory, 'site')]);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps a project's own worktree directory until it's cleared", async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-worktrees-'));

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'profile', 'state.sqlite'),
  };

  const app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });
  const look = { path: root, name: 'Site', color: 'default', icon: 'auto' } as const;

  try {
    await app.projects.editProject({ ...look, worktreeFolder: '/fixture/site-worktrees/' });
    expect((await app.dashboard()).projects?.[0]).toMatchObject({
      worktreeFolder: '/fixture/site-worktrees',
    });
    expect(() => parseEditProject({ ...look, worktreeFolder: 'relative' })).toThrow('full path');

    await app.projects.editProject(look);
    expect((await app.dashboard()).projects?.[0]).not.toHaveProperty('worktreeFolder');
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps a project's own workflow until it's cleared", async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-project-workflow-'));

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'profile', 'state.sqlite'),
  };

  const app = await openFixtureApplication({ config, modelOptions: createFixtureModels().options });
  const look = { path: root, name: 'Site', color: 'default', icon: 'auto' } as const;

  try {
    await app.projects.editProject({ ...look, workflow: 'research-only' });
    expect((await app.dashboard()).projects?.[0]).toMatchObject({ workflow: 'research-only' });

    await app.projects.editProject(look);
    expect((await app.dashboard()).projects?.[0]).not.toHaveProperty('workflow');
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

const refusingHome = async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'pi-projects-refused-')));
  const site = join(home, 'site');
  const work = join(home, 'work');

  for (const path of [home, site, work, join(home, '.config')]) {
    await mkdir(join(path, '.git'), { recursive: true });
  }

  await symlink(join(home, '.config'), join(home, 'dots'));

  const config = { ...loadConfig({}), database: join(work, '.visor', 'state.sqlite') };

  const app = await openFixtureApplication({
    config,
    home,
    modelOptions: createFixtureModels().options,
  });

  return { app, home, site, work };
};

it("refuses a project where settings, secrets or Visor's own data live, even through a link", async () => {
  const { app, home, site, work } = await refusingHome();
  const paths = async () => (await app.dashboard()).projects?.map(({ path }) => path);

  try {
    for (const [path, reason] of [
      ['~', 'is too broad'],
      [home, 'is too broad'],
      ['~/.config', 'Hidden directories'],
      ['~/dots', 'Hidden directories'],
      [work, 'is too broad'],
      [join(work, '.visor'), "Visor's own data directory"],
      ['/etc', "not one of the system's"],
    ]) {
      await expect(app.projects.addProject({ path })).rejects.toThrow(reason);
    }

    await expect(app.projects.addProjects({ paths: [site, work] })).rejects.toThrow('holds it');
    expect(await paths()).toEqual([]);

    expect(await app.projects.findRepositories({ folder: '~' })).toEqual([
      { path: site, name: 'site' },
    ]);

    await app.projects.addProject({ path: '~/site' });
    expect(await paths()).toEqual([site]);

    const look = { path: site, name: 'site', color: 'default', icon: 'auto' } as const;

    for (const [worktreeDirectory, reason] of [
      [join(home, '.cache', 'worktrees'), 'Hidden directories'],
      [join(home, 'dots', 'worktrees'), 'Hidden directories'],
      [join(work, '.visor', 'worktrees'), "Visor's own data directory"],
      [home, 'is too broad'],
    ]) {
      await expect(
        app.projects.editProject({ ...look, worktreeFolder: worktreeDirectory }),
      ).rejects.toThrow(reason);
    }

    await app.projects.editProject({ ...look, worktreeFolder: join(home, 'worktrees') });
    expect((await app.dashboard()).projects?.[0]?.worktreeFolder).toBe(join(home, 'worktrees'));
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});

it('links Jira keys only to projects, and starts their tickets only in a project', async () => {
  const { app, home, site } = await refusingHome();

  const save = async (settings: Partial<SettingsValues>) => {
    const current = await app.settings.snapshot();

    return app.settings.update({
      revision: current.revision,
      settings: { ...current.settings, ...settings },
    });
  };

  try {
    await expect(save({ jiraProjects: { PROJ: [site] } })).rejects.toThrow(
      'Link only your projects',
    );

    await app.projects.addProject({ path: site });
    await save({ jiraProjects: { PROJ: [site] } });
    expect((await app.settings.read()).jiraProjects).toEqual({ PROJ: [site] });

    await app.projects.removeProject({ path: site });
    await expect(
      app.jira.createTicket({ key: 'PROJ-1', summary: 'Fix it', description: '' }),
    ).rejects.toThrow('Link a project to PROJ in Settings under Jira');

    await save({ workflowDefaultMode: 'auto' });
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});

it('keeps a stored project or worktree directory the rules refuse, but uses neither', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'pi-projects-stored-')));
  const site = join(home, 'site');
  const dotfiles = join(home, '.dotfiles');
  const hiddenWorktrees = join(home, '.cache', 'worktrees');

  for (const path of [site, dotfiles]) await mkdir(join(path, '.git'), { recursive: true });

  const options = {
    config: { ...loadConfig({}), database: join(home, 'profile', 'state.sqlite') },
    home,
    modelOptions: createFixtureModels().options,
  };

  let app = await openFixtureApplication(options);

  await seedProjects(app, [site, dotfiles]);
  await app.root.commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, app.root.id);
    const entry = projects[site];

    if (entry) entry.worktreeFolder = hiddenWorktrees;
  }, BACKGROUND_CONTEXT);
  await app.close();
  app = await openFixtureApplication(options);

  try {
    const dashboard = await app.dashboard();

    expect(dashboard.projects?.map(({ path }) => path)).toEqual([site]);
    expect(dashboard.projects?.[0]).not.toHaveProperty('worktreeFolder');
    expect(dashboard.projects?.[0]?.worktreeFolderRefused).toContain('Hidden directories');
    expect(dashboard.refusedProjects).toEqual([
      { path: dotfiles, name: '.dotfiles', reason: expect.stringContaining('Hidden directories') },
    ]);

    const tidy = await storeLocalTask(app, { title: 'Tidy', body: '', repository: dotfiles });

    await expect(app.localTasks.startLocalTask(tidy.id, { revision: 0 })).rejects.toThrow(
      'Choose one of your projects',
    );

    const current = await app.settings.snapshot();

    await expect(
      app.settings.update({
        revision: current.revision,
        settings: { ...current.settings, jiraProjects: { PROJ: [dotfiles] } },
      }),
    ).rejects.toThrow('Link only your projects');
    expect((await app.code.folders()).map(({ path }) => path)).not.toContain(dotfiles);
    expect(await worktreeDirectoryOf(app.harness, app.root, BACKGROUND_CONTEXT, site)).toBe(
      `${site}.worktrees`,
    );

    await app.projects.removeProject({ path: dotfiles });
    expect((await app.dashboard()).refusedProjects).toEqual([]);
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
  }
});

it('puts the projects of a deleted VM back on this computer, and no others', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-project-vm-')));
  const [site, docs] = [join(directory, 'site'), join(directory, 'docs')];
  const cli = join(directory, 'visor');
  const { VISOR_CLI_PATH } = process.env;

  for (const path of [site, docs]) await Bun.spawn(['git', 'init', '--quiet', path]).exited;

  const config = { ...loadConfig({}), database: join(directory, 'profile', 'state.sqlite') };
  const { options } = createFixtureModels();
  const app = await openFixtureApplication({ config, modelOptions: options });

  await Bun.write(
    cli,
    `#!/bin/sh
cat > /dev/null
case "$2" in
  list) echo '{"ok":true,"result":[]}' ;;
  remove) echo '{"ok":true,"result":{"removed":true}}' ;;
esac
`,
  );
  await chmod(cli, 0o755);
  process.env.VISOR_CLI_PATH = cli;

  try {
    await app.projects.addProjects({ paths: [site, docs] });

    for (const [path, vm] of [
      [site, directory],
      [docs, docs],
    ] as const) {
      await app.projects.editProject(
        parseEditProject({ path, name: basename(path), color: 'default', icon: 'auto', vm }),
      );
    }

    await app.vms.act('remove', directory);

    const chosen = ((await app.dashboard()).projects ?? []).map(({ path, vm }) => [path, vm]);

    expect(new Map(chosen as [string, string | null][])).toEqual(
      new Map([
        [site, null],
        [docs, docs],
      ]),
    );
  } finally {
    if (VISOR_CLI_PATH === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = VISOR_CLI_PATH;

    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it('gives a VM no files of a project inside its folder that runs somewhere else', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-projects-'));
  const { options } = createFixtureModels();

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(directory, 'state.sqlite') },
    modelOptions: options,
  });

  const addedAt = new Date(0).toISOString();

  try {
    await app.root.commit(async (tx) => {
      Object.assign((await tx.doc(ProjectsDoc, app.root.id)).projects, {
        '/work': { addedAt, vm: '/work' },
        '/work/here': { addedAt, vm: null },
        '/work/own': { addedAt, vm: '/work/own' },
        '/work/shared': { addedAt, vm: '/work' },
      });
    }, BACKGROUND_CONTEXT);

    const late = {
      harness: () => app.harness,
      root: () => app.root,
      context: BACKGROUND_CONTEXT,
    };

    expect(await projectsInVm(late, '/work')).toEqual(['/work', '/work/shared']);
    expect(await projectsInVm(late, '/work/own')).toEqual(['/work/own']);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

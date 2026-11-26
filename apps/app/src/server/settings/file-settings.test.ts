import { afterEach, expect, test } from 'bun:test';
import {
  chmod,
  lstat,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';

import { createAuthFixture } from '@/server/auth/auth.fixture';

import { createSettingsRepository, type SettingsRepository } from './repository';
import { defaultSettings } from './settings';

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const f = await createAuthFixture();

  cleanups.push(f.close);

  const root = dirname(f.database);
  const path = join(root, 'config.json');

  const open = async () => {
    const repository = await createSettingsRepository(f.store);

    cleanups.push(repository.close);

    return repository;
  };

  const json = async (name: string) => JSON.parse(await readFile(join(root, name), 'utf8'));

  return { ...f, root, path, open, json, contents: () => readFile(path, 'utf8') };
};

// A dotfiles repository outside the profile, with config.json stowed into the profile as a link.
const stow = async (path: string, text: string) => {
  const dotfiles = await mkdtemp(join(tmpdir(), 'visor-dotfiles-'));
  const target = join(dotfiles, 'config.json');

  cleanups.push(() => rm(dotfiles, { recursive: true, force: true }));
  await writeFile(target, text, { mode: 0o644 });
  await chmod(target, 0o644);
  await rm(path, { force: true });
  await symlink(target, path);

  return target;
};

// macOS drops file events that land just after a watch starts, so retry the write until the
// watcher hears one or time out.
const editUntilHeard = async (
  repository: SettingsRepository,
  write: () => Promise<void>,
  timeoutMs = 5_000,
) => {
  const deadline = Date.now() + timeoutMs;
  let heard = false;
  const settled = Promise.withResolvers<void>();

  const stop = repository.watch(() => {
    heard = true;
    settled.resolve();
  });

  try {
    while (!heard) {
      const remaining = deadline - Date.now();

      if (remaining <= 0) throw new Error('Timed out waiting for settings file watch event.');

      await write();

      let timer: ReturnType<typeof setTimeout> | undefined;

      await Promise.race([
        settled.promise,
        new Promise<void>((done) => {
          timer = setTimeout(done, Math.min(250, remaining));
        }),
      ]);
      clearTimeout(timer);
    }
  } finally {
    stop();
  }
};

const firstTheme = BUILT_IN_THEMES[1]?.id ?? 'one-dark';

test("a new profile keeps this machine's settings in local.json and only the owner's changes in config.json", async () => {
  const f = await fixture();
  const repository = await f.open();
  const { settings } = await repository.read();

  expect(await f.json('config.json')).toEqual({ version: 2 });
  expect((await f.json('local.json')).settings).toMatchObject({
    host: settings.host,
    port: settings.port,
    origin: settings.origin,
  });
  expect((await lstat(join(f.root, 'local.json'))).mode & 0o777).toBe(0o600);

  await repository.update({
    revision: 1,
    settings: { ...settings, port: 4330, model: 'fixture/next' },
  });

  expect(await f.json('config.json')).toEqual({ version: 2, settings: { model: 'fixture/next' } });
  expect((await f.json('local.json')).settings.port).toBe(4330);
});

test('a save through a stow link patches only what changed, keeps comments and leaves the link a link', async () => {
  const f = await fixture();

  const target = await stow(
    f.path,
    `{
  // My Visor, kept in dotfiles.
  "version": 2,
  "settings": {
    "projectChatRetentionDays": 7, // a week is plenty
  },
}
`,
  );

  const repository = await f.open();
  const saved = await repository.read();

  expect(saved.settings.projectChatRetentionDays).toBe(7);

  await repository.update({
    revision: saved.revision,
    settings: { ...saved.settings, botChatRetentionDays: 5 },
  });
  await repository.appearance.update((current) => ({ ...current, theme: firstTheme }));

  const text = await readFile(target, 'utf8');

  expect(text).toStartWith('{\n  // My Visor, kept in dotfiles.\n  "version": 2,');
  expect(text).toContain('"projectChatRetentionDays": 7, // a week is plenty');
  expect((await lstat(f.path)).isSymbolicLink()).toBe(true);
  expect((await lstat(target)).mode & 0o777).toBe(0o644);
  expect(text).toContain('// My Visor, kept in dotfiles.');
  expect(text).toContain('// a week is plenty');
  expect(text).toContain('"botChatRetentionDays": 5');
  expect(await repository.appearance.read()).toMatchObject({ theme: firstTheme });
});

test('an edit made outside Visor applies live and moves the revision', async () => {
  const f = await fixture();
  const repository = await f.open();
  const before = await repository.read();

  await editUntilHeard(repository, () =>
    writeFile(f.path, JSON.stringify({ version: 2, settings: { botChatRetentionDays: 9 } })),
  );

  expect(await repository.read()).toMatchObject({
    revision: before.revision + 1,
    settings: { botChatRetentionDays: 9 },
  });
  await expect(
    repository.update({ revision: before.revision, settings: before.settings }),
  ).rejects.toThrow('Reload');
});

test('a broken edit keeps the last good settings, says where it is, and refuses saves until fixed', async () => {
  const f = await fixture();
  const repository = await f.open();
  const saved = await repository.read();

  await repository.update({
    revision: saved.revision,
    settings: { ...saved.settings, botChatRetentionDays: 4 },
  });

  const good = await repository.read();
  const path = await realpath(f.path);

  await writeFile(
    f.path,
    '{\n  "version": 2,\n  "settings": { "botChatRetentionDays": 6 \n  "x": 1 }\n}\n',
  );

  expect(await repository.read()).toEqual(good);
  expect(await repository.file()).toEqual({
    path,
    problem: { message: 'Comma expected.', line: 4, column: 3 },
  });
  await expect(
    repository.update({ revision: good.revision, settings: good.settings }),
  ).rejects.toMatchObject({
    code: 'settings-file-invalid',
    message: expect.stringContaining('line 4'),
  });
  await expect(repository.appearance.update((current) => current)).rejects.toThrow('line 4');

  expect((await (await f.open()).read()).settings).toEqual(good.settings);

  await writeFile(f.path, JSON.stringify({ version: 2, settings: { botChatRetentionDays: 6 } }));

  expect((await repository.read()).settings.botChatRetentionDays).toBe(6);
  expect(await repository.file()).toEqual({ path });
});

test("a setting of this machine's in config.json, or one that doesn't fit, is a problem at its line", async () => {
  const f = await fixture();
  const repository = await f.open();

  await writeFile(f.path, '{\n  "version": 2,\n  "settings": {\n    "port": 4000\n  }\n}\n');
  expect((await repository.file()).problem).toEqual({
    message: '"port" belongs to this machine, so it goes in local.json, not here.',
    line: 4,
    column: 5,
  });

  await writeFile(f.path, '{\n  "settings": {\n    "botChatRetentionDays": -1\n  }\n}\n');
  expect((await repository.file()).problem).toMatchObject({ line: 3, column: 5 });

  await writeFile(f.path, '{ "appearance": { "theme": "gone" } }');
  expect((await repository.file()).problem?.message).toContain('Pick a theme');
});

test('a config.json others can change, or a link to nothing, is a problem rather than a lost profile', async () => {
  const f = await fixture();
  const repository = await f.open();
  const good = await repository.read();

  await chmod(f.path, 0o666);
  expect((await repository.file()).problem?.message).toContain('only you can change');
  expect(await repository.read()).toEqual(good);

  await unlink(f.path);
  await symlink(join(f.root, 'gone.json'), f.path);
  expect((await repository.file()).problem).toBeDefined();
  expect(await repository.read()).toEqual(good);
});

test("a profile's settings file from before the split is backed up and split, once, losing nothing", async () => {
  const f = await fixture();

  const values = {
    ...defaultSettings(),
    port: 4391,
    origin: 'http://127.0.0.1:4391',
    instanceName: 'Desk',
    botChatRetentionDays: 8,
    jiraProjects: { PROJ: ['/fixture/development/proj'] },
    projectsFolder: '/fixture/development',
  };

  const old = JSON.stringify({ version: 1, settings: values });

  await writeFile(f.path, old, { mode: 0o600 });

  const repository = await f.open();
  const { projectsFolder, ...current } = values;

  expect((await repository.read()).settings).toEqual(current);
  expect(await repository.retiredProjectsFolder()).toBe(projectsFolder);
  expect(await readFile(join(f.root, 'config.v1.json'), 'utf8')).toBe(old);
  expect(await f.json('config.json')).toEqual({
    version: 2,
    settings: { botChatRetentionDays: 8, projectsFolder },
  });
  expect((await f.json('local.json')).settings).toMatchObject({
    port: 4391,
    instanceName: 'Desk',
    jiraProjects: { PROJ: ['/fixture/development/proj'] },
  });

  const split = await f.contents();

  expect((await (await f.open()).read()).settings).toEqual(current);
  expect(await f.contents()).toBe(split);
  expect(await readFile(join(f.root, 'config.v1.json'), 'utf8')).toBe(old);

  const saved = await repository.read();

  await repository.update({ revision: saved.revision, settings: saved.settings });
  expect(await repository.retiredProjectsFolder()).toBeUndefined();
  expect(await f.contents()).not.toContain('projectsFolder');
});

test('watchers hear appearance changes, and a settings save is not an appearance change', async () => {
  const f = await fixture();
  const repository = await f.open();
  let changes = 0;
  const stop = repository.appearance.watch(() => changes++);
  const saved = await repository.read();

  await repository.update({
    revision: saved.revision,
    settings: { ...saved.settings, botChatRetentionDays: 3 },
  });
  expect(changes).toBe(0);
  await repository.appearance.update((current) => ({ ...current, sidebarDensity: 'compact' }));
  expect(changes).toBe(1);
  expect((await repository.read()).revision).toBe(saved.revision + 1);
  expect(await f.json('config.json')).toMatchObject({ appearance: { sidebarDensity: 'compact' } });

  stop();
});

test("a local.json that doesn't read keeps this machine's last settings and names the file, rather than stopping Visor", async () => {
  const f = await fixture();
  const repository = await f.open();
  const saved = await repository.read();

  const good = await repository.update({
    revision: saved.revision,
    settings: { ...saved.settings, port: 4377 },
  });

  const local = join(await realpath(f.root), 'local.json');

  await writeFile(join(f.root, 'local.json'), '{\n  "version": 1,\n  "settings": {\n}', {
    mode: 0o600,
  });

  expect(await repository.read()).toEqual(good);
  expect(await repository.file()).toEqual({
    path: local,
    problem: { message: 'Close brace expected.', line: 4, column: 2 },
  });
  await expect(
    repository.update({ revision: good.revision, settings: good.settings }),
  ).rejects.toThrow(`${local} line 4`);
});

test('a config.json gone for a moment, as while it is stowed, keeps the last settings and writes nothing', async () => {
  const f = await fixture();
  const repository = await f.open();
  const saved = await repository.read();

  await repository.appearance.update((current) => ({ ...current, theme: firstTheme }));

  const good = await repository.update({
    revision: saved.revision,
    settings: { ...saved.settings, botChatRetentionDays: 5 },
  });

  const text = await f.contents();

  await unlink(f.path);

  expect(await repository.read()).toEqual(good);
  expect(await repository.appearance.read()).toMatchObject({ theme: firstTheme });
  expect((await repository.file()).problem?.message).toContain('missing');
  await expect(
    repository.update({ revision: good.revision, settings: good.settings }),
  ).rejects.toMatchObject({ code: 'settings-file-invalid' });
  expect(await lstat(f.path).catch(() => undefined)).toBeUndefined();

  const target = await stow(f.path, text);

  expect(await readFile(target, 'utf8')).toBe(text);
  expect(await repository.read()).toEqual(good);
  expect((await repository.file()).problem).toBeUndefined();
});

import { afterEach, expect, test } from 'bun:test';
import { chmod, lstat, readFile, symlink, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { RESEARCH_ONLY_WORKFLOW } from '@visor/shared/workflow-config';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { settings } from '@/server/database/schema';

import { createSettingsRepository, parseSettingsUpdate } from './repository';
import { defaultSettings } from './settings';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) {
    await close();
  }
});

const fixture = async () => {
  const f = await createAuthFixture();

  cleanups.push(f.close);

  const path = join(dirname(f.database), 'config.json');
  const open = () => createSettingsRepository(f.store);
  const contents = () => readFile(path, 'utf8');

  return { ...f, path, open, contents };
};

const edit = (path: string, values: unknown) =>
  writeFile(path, JSON.stringify({ version: 1, settings: values }), { mode: 0o600 });

test('reads a profile saved with the removed Board in the rail, and takes a save that still names it', async () => {
  const f = await fixture();
  const repository = await f.open();
  const { settings: saved } = await repository.read();

  await edit(f.path, {
    ...saved,
    sidebarOrder: ['chat', 'board', 'divider', 'todos'],
    sidebarOff: ['board', 'calendar'],
  });

  const current = await (await f.open()).read();

  expect(current.settings.sidebarOrder).toEqual(['chat', 'divider', 'todos']);
  expect(current.settings.sidebarOff).toEqual(['calendar']);

  // A client still on a build with the Board sends it back as it saves.
  const update = parseSettingsUpdate({
    revision: current.revision,
    settings: { ...current.settings, sidebarOrder: ['board', 'chat'], sidebarOff: ['board'] },
  });

  await repository.update(update);

  expect((await repository.read()).settings).toMatchObject({
    sidebarOrder: ['chat'],
    sidebarOff: [],
  });
});

test('reads a file saved with a Projects folder, which the next save leaves out', async () => {
  const f = await fixture();
  const repository = await f.open();
  const { settings: saved } = await repository.read();

  await edit(f.path, { ...saved, projectsFolder: '/fixture/development' });

  const current = await repository.read();

  expect(current.settings).toEqual(saved);
  expect(await repository.retiredProjectsFolder()).toBe('/fixture/development');

  await repository.update({ revision: current.revision, settings: current.settings });

  expect(await repository.retiredProjectsFolder()).toBeUndefined();
  expect(await f.contents()).not.toContain('projectsFolder');
});

test('keeps settings in config.json with only a fingerprint in SQL and preserves CAS/restart/model defaults', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();
  const saved = initial.settings;

  expect(initial).toMatchObject({ revision: 1, activeRevision: 1, restartRequired: false });
  expect((await lstat(f.path)).mode & 0o777).toBe(0o600);
  expect(JSON.parse(await f.contents())).toEqual({ version: 1, settings: saved });

  const metadata = JSON.parse(f.store.db.select().from(settings).get()?.value ?? 'null');

  expect(metadata).toEqual({
    format: 'visor/file-settings',
    version: 1,
    fingerprint: expect.any(String),
  });
  expect(metadata).not.toHaveProperty('settings');

  const hot = await repository.update({
    revision: 1,
    settings: {
      ...saved,
      workflowDefaultMode: 'auto',
      model: 'fixture/next',
    },
  });

  expect(hot).toMatchObject({ revision: 2, activeRevision: 1, restartRequired: false });

  const next = await repository.update({ revision: 2, settings: { ...hot.settings, port: 4330 } });

  expect(next).toMatchObject({ revision: 3, activeRevision: 1, restartRequired: true });
  await expect(repository.update({ revision: 2, settings: saved })).rejects.toThrow('Reload');
  expect(await (await f.open()).read()).toMatchObject({
    activeRevision: 3,
    restartRequired: false,
  });
  await repository.favorites.set('starred/model', true);
  await repository.chosenModels.write({ 'only-provider': ['only-model'] });
  expect(await repository.favorites.read()).toEqual(['starred/model']);
  expect(await f.contents()).not.toMatch(/starred\/model|only-model/);
});

test('detects normalized manual edits without a revision and rejects stale updates before writing', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();
  const manual = { ...initial.settings, port: 4399 };

  await edit(f.path, manual);
  await expect(
    repository.update({ revision: initial.revision, settings: initial.settings }),
  ).rejects.toThrow('Reload');
  expect(await repository.read()).toMatchObject({
    revision: 2,
    restartRequired: true,
    settings: manual,
  });
  await writeFile(
    f.path,
    JSON.stringify({ settings: Object.fromEntries(Object.entries(manual).reverse()), version: 1 }),
  );
  expect((await repository.read()).revision).toBe(2);
  expect(await (await f.open()).read()).toMatchObject({
    revision: 2,
    activeRevision: 2,
    restartRequired: false,
  });
});

test('malformed or secret-bearing files never replace SQL', async () => {
  const f = await fixture();
  const original = f.store.db.select().from(settings).get()?.value;

  for (const contents of [
    '{broken',
    JSON.stringify({ version: 2, settings: defaultSettings() }),
    JSON.stringify({ version: 1, settings: { ...defaultSettings(), password: 'fixture-secret' } }),
    JSON.stringify({ version: 1, settings: {}, secret: 'fixture-secret' }),
  ]) {
    await writeFile(f.path, contents, { mode: 0o600 });
    await expect(f.open()).rejects.toThrow();
    expect(f.store.db.select().from(settings).get()?.value).toBe(original);
    expect(await f.contents()).toBe(contents);
  }

  const manual = { ...defaultSettings(), port: 4391 };

  await edit(f.path, manual);
  expect((await (await f.open()).read()).settings).toEqual(manual);
});

test('a missing config errors and malformed updates retain the only stable source', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();
  const before = await f.contents();

  const withToken = { ...initial.settings, token: 'fixture-secret' };

  await expect(repository.update({ revision: 1, settings: withToken })).rejects.toMatchObject({
    code: 'invalid-request',
  });
  expect(await f.contents()).toBe(before);
  await writeFile(f.path, '{broken');
  await expect(repository.read()).rejects.toThrow();
  await expect(repository.update({ revision: 1, settings: initial.settings })).rejects.toThrow();
  expect(await f.contents()).toBe('{broken');
  await unlink(f.path);
  await expect(f.open()).rejects.toThrow();
  await expect(repository.read()).rejects.toThrow();
  expect(f.store.db.select().from(settings).get()?.value).toContain('visor/file-settings');
});

test('rejects unsafe permissions and symlinks without replacing files or SQL', async () => {
  const f = await fixture();
  const original = f.store.db.select().from(settings).get()?.value;
  const target = join(dirname(f.path), 'dotfile.json');

  await edit(target, defaultSettings());
  await unlink(f.path);
  await symlink(target, f.path);
  await expect(f.open()).rejects.toThrow('unsafe');
  await unlink(f.path);
  await edit(f.path, defaultSettings());
  await chmod(f.path, 0o644);
  await expect(f.open()).rejects.toThrow('unsafe');
  expect(f.store.db.select().from(settings).get()?.value).toBe(original);
  expect(JSON.parse(await readFile(target, 'utf8')).settings).toEqual(defaultSettings());
});

test('a file published before a failed SQL update remains canonical and advances revision on retry', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();
  const next = { ...initial.settings, port: 4388 };

  f.store.connection.exec(`
    CREATE TRIGGER reject_settings_update BEFORE UPDATE ON durable_settings
    BEGIN SELECT RAISE(ABORT, 'fixture update failure'); END;
  `);
  await expect(repository.update({ revision: initial.revision, settings: next })).rejects.toThrow(
    'fixture update failure',
  );
  expect(JSON.parse(await f.contents()).settings).toEqual(next);
  f.store.connection.exec('DROP TRIGGER reject_settings_update');
  expect(await repository.read()).toMatchObject({ revision: initial.revision + 1, settings: next });
  await expect(
    repository.update({ revision: initial.revision, settings: initial.settings }),
  ).rejects.toThrow('Reload');
});

test.skipIf(process.getuid?.() === 0)(
  'failed file writes retain the stable config and its revision',
  async () => {
    const f = await fixture();
    const repository = await f.open();
    const initial = await repository.read();
    const original = await f.contents();

    await chmod(dirname(f.path), 0o500);

    try {
      await expect(
        repository.update({
          revision: initial.revision,
          settings: { ...initial.settings, port: 4378 },
        }),
      ).rejects.toThrow();
      expect(await f.contents()).toBe(original);
      expect((await repository.read()).revision).toBe(initial.revision);
    } finally {
      await chmod(dirname(f.path), 0o700);
    }
  },
);

test('keeps canonical structured values stable across file saves and reads', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();

  const next = {
    ...initial.settings,
    sidebarOff: ['todos' as const, 'todos' as const],
    hiddenCalendars: ['google:work,home'],
    instances: [{ name: 'Home, office=Visor', url: 'https://pi.example' }],
    fastMode: false,
    eventNotifications: true,
  };

  const saved = await repository.update({ revision: initial.revision, settings: next });

  expect(saved.revision).toBe(initial.revision + 1);
  expect(saved.settings).toEqual({ ...next, sidebarOff: ['todos'] });
  expect(await repository.read()).toEqual(saved);
  expect(JSON.parse(await f.contents()).settings).toEqual(saved.settings);
});

test('keeps the workflows and the Jira keys that follow them across a save and a read', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();

  const next = {
    ...initial.settings,
    workflows: [{ ...RESEARCH_ONLY_WORKFLOW, id: 'spike', name: 'Spike' }],
    jiraWorkflows: { AP: 'spike' },
  };

  const saved = await repository.update({ revision: initial.revision, settings: next });

  expect(saved.settings.workflows).toEqual(next.workflows);
  expect(saved.settings.jiraWorkflows).toEqual({ AP: 'spike' });
  expect(await repository.read()).toEqual(saved);
  expect(JSON.parse(await f.contents()).settings).toEqual(saved.settings);
});

test('resets unset defaulted settings before writing rather than inventing another revision on read', async () => {
  const f = await fixture();
  const repository = await f.open();
  const initial = await repository.read();

  const saved = await repository.update({
    revision: initial.revision,
    settings: { ...initial.settings, managedPortRange: undefined, managedSetupFiles: undefined },
  });

  expect(saved.revision).toBe(initial.revision + 1);
  expect(saved.settings.managedPortRange).toEqual(defaultSettings().managedPortRange);
  expect(saved.settings.managedSetupFiles).toEqual([]);
  expect(await repository.read()).toEqual(saved);
});

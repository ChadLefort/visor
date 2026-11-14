import { afterEach, expect, it } from 'bun:test';

import type { SettingsValues } from '@visor/shared/settings';

import { createAuthFixture } from '@/server/auth/auth.fixture';

import { createSettingsRepository } from './repository';
import { defaultSettings, readStoredSettings } from './settings';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

// The revisions, restart flag and stale writes are file-settings.test.ts's, on the same repository.
it('keeps each setting it was given, and nothing of sign-in beside them', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const repository = await createSettingsRepository(fixture.store);
  const initial = await repository.read();

  const changed: Partial<SettingsValues> = {
    workflowDefaultMode: 'auto',
    disabledTools: ['bash'],
    disabledSkills: ['pr-babysit'],
    agentsRoot: '/fixture/agents',
    webSearchProvider: 'brave',
    webFetchProvider: 'direct',
    eventReminder: '30m',
    sidebarOrder: ['usage', 'divider', 'chat'],
    sidebarOff: ['calendar'],
  };

  await repository.update({ revision: 1, settings: { ...initial.settings, ...changed } });

  const reopened = await (await createSettingsRepository(fixture.store)).read();

  expect(reopened.settings).toMatchObject(changed);
  expect(JSON.stringify(reopened)).not.toContain('betterAuth');
});

it('persists bounded per-profile favorite overrides independently of Pi settings', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const favorites = (await createSettingsRepository(fixture.store)).favorites;

  await favorites.write('personal', [{ key: 'fixture/model', favorite: true }]);
  await favorites.write('work', [{ key: 'fixture/model', favorite: false }]);
  expect(await favorites.read('personal')).toEqual([{ key: 'fixture/model', favorite: true }]);
  expect(await favorites.read('work')).toEqual([{ key: 'fixture/model', favorite: false }]);
  await expect(favorites.write('work', [{ key: 'invalid', favorite: true }])).rejects.toThrow();
  expect(await favorites.read('work')).toEqual([{ key: 'fixture/model', favorite: false }]);
});

it('drops sidebar views this build doesn’t know rather than refusing the settings', () => {
  expect(
    readStoredSettings({
      ...defaultSettings(),
      sidebarOrder: ['chat', 'retired', 'divider'],
      sidebarOff: ['retired', 'todos', 'todos'],
    }),
  ).toMatchObject({ sidebarOrder: ['chat', 'divider'], sidebarOff: ['todos'] });
});

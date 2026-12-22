import { afterEach, expect, it } from 'bun:test';

import type { SettingsValues } from '@visor/shared/settings/settings';

import { createAuthFixture } from '~/server/auth/auth.fixture';

import { createSettingsRepository } from './repository';
import { defaultSettings, readStoredSettings } from './settings';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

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

it('keeps favorites and chosen models in the database, bounded and apart from Pi', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const { favorites, chosenModels } = await createSettingsRepository(fixture.store);

  expect(await favorites.set('fixture/b', true)).toEqual(['fixture/b']);
  expect(await favorites.set('fixture/a', true)).toEqual(['fixture/a', 'fixture/b']);
  expect(await favorites.set('fixture/a', true)).toEqual(['fixture/a', 'fixture/b']);
  expect(await favorites.set('fixture/b', false)).toEqual(['fixture/a']);
  expect(await favorites.set('fixture/never', false)).toEqual(['fixture/a']);
  await expect(favorites.set('invalid', true)).rejects.toThrow();

  for (let index = 1; index < 2048; index++) await favorites.set(`fixture/${index}`, true);

  await expect(favorites.set('fixture/over', true)).rejects.toThrow('favorite limit');
  expect(await favorites.read()).toHaveLength(2048);

  expect(await chosenModels.read()).toBeUndefined();
  await chosenModels.write({});
  expect(await chosenModels.read()).toEqual({});
  await chosenModels.write({ fixture: ['a'], other: [] });
  expect(await chosenModels.read()).toEqual({ fixture: ['a'], other: [] });
  await expect(chosenModels.write({ fixture: ['a', 'a'] })).rejects.toThrow();
  await expect(chosenModels.write({ 'bad/provider': [] })).rejects.toThrow();
  expect(await chosenModels.read()).toEqual({ fixture: ['a'], other: [] });
});

it('falls back to the standard search engine for one this build doesn’t know', () => {
  const read = (searchEngine: string) =>
    readStoredSettings({ ...defaultSettings(), searchEngine }).searchEngine;

  expect(read('brave')).toBe('brave');
  expect(read('retired')).toBeUndefined();
});

it('keeps the new tab sections and favorites this build can show', () => {
  expect(
    readStoredSettings({
      ...defaultSettings(),
      newTabSections: [
        { id: 'retired', on: true },
        { id: 'recent', on: false },
      ],
      browserFavorites: [
        { url: 'file:///etc/hosts', title: 'Hosts' },
        { url: 'https://aperture.test/', title: 'Aperture' },
      ],
    }),
  ).toMatchObject({
    newTabSections: [
      { id: 'recent', on: false },
      { id: 'favorites', on: true },
      { id: 'proxied', on: true },
      { id: 'localhost', on: true },
    ],
    browserFavorites: [{ url: 'https://aperture.test/', title: 'Aperture' }],
  });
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

it('keeps the Home cards this build knows, each id once, rather than refusing the settings', () => {
  expect(
    readStoredSettings({
      ...defaultSettings(),
      homeCards: [
        { id: 'clock', kind: 'clock' },
        { id: 'radar', kind: 'radar' },
        { id: 'clock', kind: 'todos' },
        { id: 'todos', kind: 'todos' },
        { id: 'atlas', kind: 'server', system: 'atlas1', x: 0, y: 6, w: 5, h: 4, title: 'Atlas' },
      ],
    }).homeCards,
  ).toEqual([
    { id: 'clock', kind: 'clock' },
    { id: 'todos', kind: 'todos' },
    { id: 'atlas', kind: 'server', system: 'atlas1', x: 0, y: 6, w: 5, h: 4, title: 'Atlas' },
  ]);
});

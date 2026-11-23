import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import { BUILT_IN_THEMES, DEFAULT_APPEARANCE, type Theme } from '@visor/shared/appearance/themes';

import {
  chooseTheme,
  moveAppearanceToFile,
  parseAppearanceInput,
  readActiveTheme,
} from '@/server/appearance/appearance';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import { ownerDoc } from '@/server/database/owner-doc';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createSettingsRepository } from '@/server/settings/repository';

const cleanup: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-appearance-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
};

// An app on a real profile, whose appearance lives in its config.json.
const openProfileApp = async () => {
  const owner = await createAuthFixture();

  cleanup.push(owner.close);

  const settings = await createSettingsRepository(owner.store);

  cleanup.push(settings.close);

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: owner.database },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    settings,
  });

  cleanup.push(() => app.close());

  const config = async () =>
    JSON.parse(await readFile(join(dirname(owner.database), 'config.json'), 'utf8'));

  return { app, settings, config };
};

const mine: Theme = { ...(BUILT_IN_THEMES[3] as Theme), id: 'custom-mine', name: 'Mine' };

test('the chosen theme and custom ones reach every device through the dashboard', async () => {
  const app = await openApp();

  expect((await app.dashboard()).appearance).toEqual({ theme: 'one-dark', custom: [] });
  await app.settings.appearance.update(() => ({ theme: 'custom-mine', custom: [mine] }));
  expect((await app.dashboard()).appearance).toEqual({ theme: 'custom-mine', custom: [mine] });
});

test('sidebar layout choices that don’t fit are refused', () => {
  const appearance = {
    theme: 'nord',
    custom: [],
    sidebarWidths: { navigation: 378, details: 412 },
  };

  expect(parseAppearanceInput(appearance)).toEqual(appearance);
  expect(() => parseAppearanceInput({ ...appearance, sidebarDensity: 'tiny' })).toThrow();

  for (const sidebarWidths of [
    null,
    {},
    { navigation: 378 },
    { navigation: '378', details: 412 },
    { navigation: SIDEBAR_LIMITS.navigation.min - 1, details: 412 },
    { navigation: SIDEBAR_LIMITS.navigation.max + 1, details: 412 },
    { navigation: 378, details: SIDEBAR_LIMITS.details.min - 1 },
    { navigation: 378, details: SIDEBAR_LIMITS.details.max + 1 },
    { navigation: 378.5, details: 412 },
  ]) {
    expect(() => parseAppearanceInput({ ...appearance, sidebarWidths })).toThrow();
  }

  expect(() => parseAppearanceInput({ theme: 'custom-gone', custom: [] })).toThrow('Pick a theme');
  expect(() =>
    parseAppearanceInput({
      theme: 'custom-mine',
      custom: [{ ...mine, palette: { ...mine.palette, bg: 'black' } }],
    }),
  ).toThrow('Pick a theme');
});

test('choosing a theme, as the CLI does, keeps custom themes and layout and refuses an unknown one', async () => {
  const { settings, config } = await openProfileApp();
  const appearance = { theme: 'nord', custom: [mine], sidebarDensity: 'compact' as const };

  await settings.appearance.update(() => appearance);
  expect(await chooseTheme(settings.appearance, 'custom-mine')).toEqual({
    ...appearance,
    theme: 'custom-mine',
  });
  await expect(chooseTheme(settings.appearance, 'custom-gone')).rejects.toThrow('Pick a theme');
  expect((await config()).appearance).toEqual({ ...appearance, theme: 'custom-mine' });
});

test('a theme chosen while another client saves keeps what that client saved', async () => {
  const { settings } = await openProfileApp();
  const theirs: Theme = { ...mine, id: 'custom-theirs', name: 'Theirs' };

  await settings.appearance.update(() => ({ theme: 'nord', custom: [mine] }));
  await Promise.all([
    settings.appearance.update((current) => ({ ...current, custom: [mine, theirs] })),
    chooseTheme(settings.appearance, 'custom-mine'),
  ]);

  expect(await settings.appearance.read()).toEqual({
    theme: 'custom-mine',
    custom: [mine, theirs],
  });
});

test('watchers hear each saved change, and the active theme reads as concrete tokens', async () => {
  const { settings } = await openProfileApp();
  let changes = 0;
  const stop = settings.appearance.watch(() => changes++);

  expect(await readActiveTheme(settings.appearance)).toMatchObject({
    id: 'one-dark',
    scheme: 'dark',
    tokens: { bg: '#1b1f24' },
  });

  await chooseTheme(settings.appearance, 'github-light');
  await settings.appearance.update(() => ({ theme: 'custom-mine', custom: [mine] }));

  const active = await readActiveTheme(settings.appearance);

  expect(changes).toBe(2);
  expect(active).toMatchObject({ id: 'custom-mine', name: 'Mine', scheme: mine.scheme });
  expect(Object.values(active.tokens).join(' ')).not.toMatch(/var\(|color-mix/);

  stop();
  await chooseTheme(settings.appearance, 'one-dark');
  expect(changes).toBe(2);
});

const oldDoc = ownerDoc('durable.appearance', () => DEFAULT_APPEARANCE);

test('an appearance from before config.json held it moves there once, and the old copy goes', async () => {
  const { app, settings, config } = await openProfileApp();

  await oldDoc.write(app.context, (doc) => {
    doc.theme = 'custom-mine';
    doc.custom = [mine];
  });
  await moveAppearanceToFile(app.context, settings.appearance);

  expect((await config()).appearance).toEqual({ theme: 'custom-mine', custom: [mine] });
  expect(
    await app.context.harness().snapshot(oldDoc.Doc, app.context.root().id, app.context.context),
  ).toBeUndefined();
});

test('a config.json that already has an appearance, like a stowed one, keeps it over the old copy', async () => {
  const { app, settings } = await openProfileApp();

  await settings.appearance.update(() => ({ theme: 'nord', custom: [] }));
  await oldDoc.write(app.context, (doc) => {
    doc.theme = 'github-light';
  });
  await moveAppearanceToFile(app.context, settings.appearance);

  expect(await settings.appearance.read()).toEqual({ theme: 'nord', custom: [] });
});

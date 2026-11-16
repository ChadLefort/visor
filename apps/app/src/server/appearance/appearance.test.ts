import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { BUILT_IN_THEMES, type Theme } from '@visor/shared/appearance/themes';

import {
  chooseTheme,
  parseAppearanceInput,
  readActiveTheme,
  saveAppearance,
  watchAppearance,
} from '@/server/appearance/appearance';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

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

const mine: Theme = { ...(BUILT_IN_THEMES[3] as Theme), id: 'custom-mine', name: 'Mine' };

test('the chosen theme and custom ones reach every device through the dashboard', async () => {
  const app = await openApp();

  expect((await app.dashboard()).appearance).toEqual({ theme: 'one-dark', custom: [] });
  expect(await saveAppearance(app.context, { theme: 'custom-mine', custom: [mine] })).toEqual({
    theme: 'custom-mine',
    custom: [mine],
  });
  expect((await app.dashboard()).appearance?.theme).toBe('custom-mine');
});

test('sidebar density persists in appearance and rejects invalid choices', async () => {
  const app = await openApp();
  const appearance = { theme: 'custom-mine', custom: [mine], sidebarDensity: 'compact' as const };

  await saveAppearance(app.context, appearance);
  expect((await app.dashboard()).appearance).toEqual(appearance);
  await saveAppearance(app.context, { ...appearance, sidebarDensity: 'comfortable' });
  expect((await app.dashboard()).appearance?.sidebarDensity).toBe('comfortable');
  expect(() => parseAppearanceInput({ ...appearance, sidebarDensity: 'tiny' })).toThrow();
  expect((await app.dashboard()).appearance?.sidebarDensity).toBe('comfortable');
});

test('independent sidebar widths persist with appearance and invalid widths leave it unchanged', async () => {
  const app = await openApp();

  const appearance = {
    theme: 'nord',
    custom: [],
    sidebarWidths: { navigation: 378, details: 412 },
  };

  await saveAppearance(app.context, appearance);
  expect((await app.dashboard()).appearance).toEqual(appearance);

  for (const sidebarWidths of [
    null,
    {},
    { navigation: 378 },
    { navigation: '378', details: 412 },
    { navigation: 219, details: 412 },
    { navigation: 481, details: 412 },
    { navigation: 378, details: 259 },
    { navigation: 378, details: 521 },
    { navigation: 378.5, details: 412 },
    { navigation: NaN, details: 412 },
    { navigation: 378, details: Infinity },
  ]) {
    expect(() => parseAppearanceInput({ ...appearance, sidebarWidths })).toThrow();
  }

  expect((await app.dashboard()).appearance).toEqual(appearance);
  await saveAppearance(app.context, {
    ...appearance,
    sidebarWidths: { navigation: 220, details: 520 },
  });
  expect((await app.dashboard()).appearance?.sidebarWidths).toEqual({
    navigation: 220,
    details: 520,
  });
  await saveAppearance(app.context, { theme: 'nord', custom: [] });
  expect((await app.dashboard()).appearance?.sidebarWidths).toBeUndefined();
});

test('a theme that isn’t there or isn’t whole is refused, and nothing changes', async () => {
  const app = await openApp();

  await saveAppearance(app.context, { theme: 'nord', custom: [] });
  expect(() => parseAppearanceInput({ theme: 'custom-gone', custom: [] })).toThrow('Pick a theme');
  expect(() =>
    parseAppearanceInput({
      theme: 'custom-mine',
      custom: [{ ...mine, palette: { ...mine.palette, bg: 'black' } }],
    }),
  ).toThrow('Pick a theme');
  expect((await app.dashboard()).appearance).toEqual({ theme: 'nord', custom: [] });
});

test('choosing a theme, as the CLI does, keeps the custom themes and layout and refuses an unknown one', async () => {
  const app = await openApp();
  const appearance = { theme: 'nord', custom: [mine], sidebarDensity: 'compact' as const };

  await saveAppearance(app.context, appearance);
  expect(await chooseTheme(app.context, 'custom-mine')).toEqual({
    ...appearance,
    theme: 'custom-mine',
  });
  await expect(chooseTheme(app.context, 'custom-gone')).rejects.toThrow('Pick a theme');
  expect((await app.dashboard()).appearance).toEqual({ ...appearance, theme: 'custom-mine' });
});

test('choosing a theme keeps a custom theme and layout another client saved meanwhile', async () => {
  const app = await openApp();
  const theirs: Theme = { ...mine, id: 'custom-theirs', name: 'Theirs' };
  const changed = { theme: 'nord', custom: [mine, theirs], sidebarDensity: 'compact' as const };
  let interleaved = false;

  await saveAppearance(app.context, { theme: 'nord', custom: [mine] });

  // The other client's save lands after the CLI asked and before its transaction runs.
  const racing = {
    ...app.context,
    root: () => {
      const root = app.context.root();

      return new Proxy(root, {
        get: (target, key) =>
          key === 'commit'
            ? async (...args: Parameters<typeof root.commit>) => {
                if (!interleaved) {
                  interleaved = true;
                  await saveAppearance(app.context, changed);
                }

                return target.commit(...args);
              }
            : Reflect.get(target, key),
      });
    },
  };

  expect(await chooseTheme(racing, 'custom-mine')).toEqual({ ...changed, theme: 'custom-mine' });
  expect(interleaved).toBe(true);
  expect((await app.dashboard()).appearance).toEqual({ ...changed, theme: 'custom-mine' });
});

test('watchers hear each saved change, and the active theme reads as concrete tokens', async () => {
  const app = await openApp();
  let changes = 0;
  const stop = watchAppearance(app.context, () => changes++);

  expect(await readActiveTheme(app.context)).toMatchObject({
    id: 'one-dark',
    scheme: 'dark',
    tokens: { bg: '#1b1f24' },
  });

  await Bun.sleep(10);
  await chooseTheme(app.context, 'github-light');
  await saveAppearance(app.context, { theme: 'custom-mine', custom: [mine] });

  const active = await readActiveTheme(app.context);

  expect(changes).toBeGreaterThanOrEqual(2);
  expect(active).toMatchObject({ id: 'custom-mine', name: 'Mine', scheme: mine.scheme });
  expect(Object.values(active.tokens).join(' ')).not.toMatch(/var\(|color-mix/);

  stop();

  const seen = changes;

  await chooseTheme(app.context, 'one-dark');
  expect(changes).toBe(seen);
});

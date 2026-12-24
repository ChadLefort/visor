import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import { BUILT_IN_THEMES, DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { Appearance, Theme } from '@visor/shared/appearance/themes';
import { act, useEffect } from 'react';

import { useThemeStore } from './appearance';
import type { AppearanceClient } from './appearance';
import { cliColors, currentColors, useHex } from './colors';

const definition = { sections: [], views: sharedViews };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();

  useThemeStore.getState().apply(DEFAULT_APPEARANCE);
  useThemeStore.setState({ appearance: undefined });
});

const builtIn = (id: string) => {
  const theme = BUILT_IN_THEMES.find((item) => item.id === id);

  if (!theme) throw new Error(`No built-in theme ${id}.`);

  return theme;
};

const mine: Theme = { ...builtIn('dracula'), id: 'custom-mine', name: 'Mine' };

const openThemes = async (appearance: AppearanceClient) => {
  const page = await openShell({ definition, initialView: { name: 'tools' }, appearance });

  cleanups.push(page.leave);
  await page.sees('Theme');
  await page.press('G');
  await page.enter();
  await page.sees('Search');

  return page;
};

test("starts on the owner's own theme, shows others as you reach them, and saves the one you pick", async () => {
  let saved: Appearance = { theme: mine.id, custom: [mine] };

  const page = await openThemes({
    read: async () => saved,
    choose: async (theme) => (saved = { ...saved, theme }),
  });

  await page.sees('Changes the app too');
  expect(currentColors()).toEqual(cliColors(mine));

  await page.press('ARROW_UP');
  await page.until(() => currentColors().panel !== cliColors(mine).panel);
  expect(saved.theme).toBe(mine.id);

  const reached = currentColors();

  await page.enter();
  await page.gone('Changes the app too');
  await page.until(() => saved.theme !== mine.id);
  expect(currentColors()).toEqual(reached);
  expect(currentColors()).toEqual(cliColors(builtIn(saved.theme)));
});

test('offers Auto first, marked as what nobody has changed', async () => {
  let saved: Appearance = { theme: 'one-dark', custom: [] };

  const page = await openThemes({
    read: async () => saved,
    choose: async (theme) => (saved = { ...saved, theme }),
  });

  await page.sees('follows the terminal');
  await page.press('ARROW_UP');
  await page.enter();
  await page.until(() => saved.theme === 'auto');
});

test('goes back to the theme in use when Visor cannot save another', async () => {
  const page = await openThemes({
    read: async () => undefined,
    choose: async () => {
      throw new Error('Visor backend is not running.');
    },
  });

  await page.sees('Visor is not answering');
  await page.press('ARROW_DOWN');
  await page.enter();
  await page.sees('Visor could not save the theme.');
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0]));
});

test('a new theme recolours a mounted view in place, without unmounting it', async () => {
  const lifecycle = { mounts: 0, cleanups: 0 };

  const Working = () => {
    const hex = useHex();

    useEffect(() => {
      lifecycle.mounts += 1;

      return () => {
        lifecycle.cleanups += 1;
      };
    }, []);

    return <text fg={hex.primary}>Working</text>;
  };

  const page = await openShell({
    definition: { ...definition, views: { worktrees: { render: () => <Working /> } } },
    initialView: { name: 'worktrees' },
  });

  cleanups.push(page.leave);
  await page.seesIn(cliColors(BUILT_IN_THEMES[0]).primary, 'Working');
  act(() => useThemeStore.getState().apply({ theme: 'dracula', custom: [] }));
  await page.seesIn(cliColors(builtIn('dracula')).primary, 'Working');
  expect(lifecycle).toEqual({ mounts: 1, cleanups: 0 });
});

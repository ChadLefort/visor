import { afterEach, expect, it, mock } from 'bun:test';

import { BUILT_IN_THEMES, DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { Appearance, Theme } from '@visor/shared/appearance/themes';

import { cliColors, currentColors } from './colors';

const readDurableCli = mock(async (_args: string[]) => '');

await mock.module('../cli/durable-cli', () => ({ readDurableCli }));

const { backendAppearance, currentTheme, refreshAppearance, useThemeStore } =
  await import('./appearance');

const nord = BUILT_IN_THEMES.find((theme) => theme.id === 'nord') as Theme;
const mine: Theme = { ...nord, id: 'custom-mine', name: 'Mine' };

afterEach(() => {
  useThemeStore.getState().apply(DEFAULT_APPEARANCE);
  useThemeStore.setState({ appearance: undefined });
});

it("reads the owner's appearance from the backend CLI's one line of JSON", async () => {
  readDurableCli.mockImplementation(async () =>
    JSON.stringify({ theme: 'custom-mine', custom: [mine] }),
  );

  expect(await backendAppearance().read()).toEqual({ theme: 'custom-mine', custom: [mine] });
  expect(readDurableCli).toHaveBeenCalledWith(['appearance']);
});

it('falls back, reading nothing, when Visor is missing, stopped or answers nonsense', async () => {
  for (const read of [
    async () => {
      throw new Error('Visor is unavailable.');
    },
    async () => 'Visor backend is not running.',
    async () => JSON.stringify({ theme: 'custom-gone', custom: [] }),
  ]) {
    readDurableCli.mockImplementation(read);
    expect(await backendAppearance().read()).toBeUndefined();
  }
});

it('chooses a theme through the backend CLI and refuses an answer that is not an appearance', async () => {
  readDurableCli.mockImplementation(async (args) =>
    args.includes('nord') ? JSON.stringify({ theme: 'nord', custom: [] }) : 'nope',
  );

  const client = backendAppearance();

  expect(await client.choose('nord')).toEqual({ theme: 'nord', custom: [] });
  expect(readDurableCli).toHaveBeenCalledWith(['appearance', '--theme', 'nord']);
  await expect(client.choose('dracula')).rejects.toThrow('not an appearance');
});

it("wears the chosen theme's colours, and redraws only when they differ", () => {
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0]));

  useThemeStore.getState().apply({ theme: 'custom-mine', custom: [mine] });

  const worn = currentColors();

  expect(worn).toEqual(cliColors(nord));
  expect(currentTheme(useThemeStore.getState())).toEqual(mine);

  // Nord under its own name looks the same, so nothing that reads the colours redraws.
  useThemeStore.getState().apply({ theme: 'nord', custom: [mine] });
  expect(currentColors()).toBe(worn);
});

it("follows the terminal's background on Auto, and not on a theme that was picked", () => {
  const light = BUILT_IN_THEMES.find((theme) => theme.id === 'github-light') as Theme;

  useThemeStore.getState().follow('light');
  expect(currentColors()).toEqual(cliColors(light));

  useThemeStore.getState().apply({ theme: 'nord', custom: [] });
  expect(currentColors()).toEqual(cliColors(nord));

  useThemeStore.getState().apply({ theme: 'auto', custom: [] });
  expect(currentColors()).toEqual(cliColors(light));

  useThemeStore.getState().follow('dark');
  expect(currentColors()).toEqual(cliColors(BUILT_IN_THEMES[0]));
});

it('ignores a read that started before a theme was saved, and wears one that started after', async () => {
  let answer: (appearance: Appearance) => void = () => {};

  const client = {
    read: () =>
      new Promise<Appearance | undefined>((resolve) => {
        answer = resolve;
      }),
    choose: async (theme: string) => ({ theme, custom: [] }),
  };

  const stale = refreshAppearance(client);

  useThemeStore.getState().apply(await client.choose('nord'));
  answer({ theme: 'dracula', custom: [] });
  await stale;
  expect(useThemeStore.getState().appearance?.theme).toBe('nord');
  expect(currentColors()).toEqual(cliColors(nord));

  const fresh = refreshAppearance(client);

  answer({ theme: 'dracula', custom: [] });
  await fresh;
  expect(useThemeStore.getState().appearance?.theme).toBe('dracula');
});

import { afterEach, expect, it, mock } from 'bun:test';

import {
  type Appearance,
  BUILT_IN_THEMES,
  DEFAULT_APPEARANCE,
  type Theme,
} from '@visor/shared/appearance/themes';

import { backendAppearance, currentTheme, refreshAppearance, useThemeStore } from './appearance';
import { cliColors, currentColors, DEFAULT_THEME } from './colors';

const nord = BUILT_IN_THEMES.find((theme) => theme.id === 'nord') as Theme;
const mine: Theme = { ...nord, id: 'custom-mine', name: 'Mine' };

afterEach(() => {
  useThemeStore.getState().apply(DEFAULT_APPEARANCE);
  useThemeStore.setState({ appearance: undefined });
});

it("reads the owner's appearance from the backend CLI's one line of JSON", async () => {
  const read = mock(async (_args: string[]) =>
    JSON.stringify({ theme: 'custom-mine', custom: [mine] }),
  );

  expect(await backendAppearance(read).read()).toEqual({ theme: 'custom-mine', custom: [mine] });
  expect(read).toHaveBeenCalledWith(['appearance']);
});

it('falls back, reading nothing, when Visor is missing, stopped or answers nonsense', async () => {
  for (const read of [
    async () => {
      throw new Error('Visor.app is not installed.');
    },
    async () => 'Visor backend is not running.',
    async () => JSON.stringify({ theme: 'custom-gone', custom: [] }),
  ])
    expect(await backendAppearance(read).read()).toBeUndefined();
});

it('chooses a theme through the backend CLI and refuses an answer that is not an appearance', async () => {
  const read = mock(async (args: string[]) =>
    args.includes('nord') ? JSON.stringify({ theme: 'nord', custom: [] }) : 'nope',
  );

  const client = backendAppearance(read);

  expect(await client.choose('nord')).toEqual({ theme: 'nord', custom: [] });
  expect(read).toHaveBeenCalledWith(['appearance', '--theme', 'nord']);
  await expect(client.choose('dracula')).rejects.toThrow('not an appearance');
});

it("wears the chosen theme's colours, and redraws only when they differ", () => {
  expect(currentColors()).toEqual(cliColors(DEFAULT_THEME));

  useThemeStore.getState().apply({ theme: 'custom-mine', custom: [mine] });

  const worn = currentColors();

  expect(worn).toEqual(cliColors(nord));
  expect(currentTheme(useThemeStore.getState().appearance)).toEqual(mine);

  // Nord under its own name looks the same, so nothing that reads the colours redraws.
  useThemeStore.getState().apply({ theme: 'nord', custom: [mine] });
  expect(currentColors()).toBe(worn);
  expect(currentTheme(undefined)).toBe(DEFAULT_THEME);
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

  // Visor is slow to answer the focus read; meanwhile the picker saves Nord.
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

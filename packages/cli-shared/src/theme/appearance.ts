import { type Appearance, parseAppearance, resolveTheme } from '@visor/shared/appearance/themes';
import { create } from 'zustand';

import { readDurableCli } from '../utils/durable-cli';
import { cliColors, DEFAULT_THEME, wearColors } from './colors';

export type AppearanceClient = {
  read: () => Promise<Appearance | undefined>;
  choose: (theme: string) => Promise<Appearance>;
};

const appearanceOf = (stdout: string) => {
  try {
    return parseAppearance(JSON.parse(stdout));
  } catch {
    return undefined;
  }
};

export const backendAppearance = (read = readDurableCli): AppearanceClient => ({
  read: async () => {
    try {
      return appearanceOf(await read(['appearance']));
    } catch {
      return undefined;
    }
  },
  choose: async (theme) => {
    const appearance = appearanceOf(await read(['appearance', '--theme', theme]));

    if (!appearance) throw new Error('Visor answered with something that is not an appearance.');

    return appearance;
  },
});

type ThemeState = {
  appearance?: Appearance;
  /** Counts the appearances worn, so a read that started before the latest can be told stale. */
  revision: number;
  apply: (appearance: Appearance) => void;
};

export const useThemeStore = create<ThemeState>()((set, get) => ({
  revision: 0,
  apply: (appearance) => {
    wearColors(cliColors(resolveTheme(appearance)));
    set({ appearance, revision: get().revision + 1 });
  },
}));

export const refreshAppearance = async (client: AppearanceClient) => {
  const started = useThemeStore.getState().revision;
  const appearance = await client.read();
  const { revision, apply } = useThemeStore.getState();

  if (appearance && revision === started) apply(appearance);
};

export const currentTheme = (appearance?: Appearance) =>
  appearance ? resolveTheme(appearance) : DEFAULT_THEME;

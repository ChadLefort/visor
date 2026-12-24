import { DEFAULT_APPEARANCE, parseAppearance, resolveTheme } from '@visor/shared/appearance/themes';
import type { Appearance, Scheme } from '@visor/shared/appearance/themes';
import { create } from 'zustand';

import { readDurableCli } from '../cli/durable-cli';
import { wearTheme } from './colors';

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

export const backendAppearance = (): AppearanceClient => ({
  read: async () => {
    try {
      return appearanceOf(await readDurableCli(['appearance']));
    } catch {
      return undefined;
    }
  },
  choose: async (theme) => {
    const appearance = appearanceOf(await readDurableCli(['appearance', '--theme', theme]));

    if (!appearance) throw new Error('Visor answered with something that is not an appearance.');

    return appearance;
  },
});

type ThemeState = {
  appearance?: Appearance;
  scheme: Scheme;
  revision: number;
  apply: (appearance: Appearance) => void;
  follow: (scheme: Scheme) => void;
};

export const currentTheme = ({ appearance, scheme }: Pick<ThemeState, 'appearance' | 'scheme'>) =>
  resolveTheme(appearance ?? DEFAULT_APPEARANCE, scheme);

export const useThemeStore = create<ThemeState>()((set, get) => ({
  scheme: 'dark',
  revision: 0,
  apply: (appearance) => {
    set({ appearance, revision: get().revision + 1 });
    wearTheme(currentTheme(get()));
  },
  follow: (scheme) => {
    set({ scheme });
    wearTheme(currentTheme(get()));
  },
}));

export const refreshAppearance = async (client: AppearanceClient) => {
  const started = useThemeStore.getState().revision;
  const appearance = await client.read();
  const { revision, apply } = useThemeStore.getState();

  if (appearance && revision === started) apply(appearance);
};

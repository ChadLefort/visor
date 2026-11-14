import { type Appearance, parseAppearance, resolveTheme } from '@visor/shared/appearance/themes';
import { create } from 'zustand';

import { readDurableCli } from '../utils/durable-cli';
import { cliColors, DEFAULT_THEME, wearColors } from './colors';

/** The owner's appearance, which the backend keeps, read and chosen through the bundled backend CLI. */
export type AppearanceClient = {
  /** Undefined when Visor isn't running or answers with something that isn't an appearance. */
  read: () => Promise<Appearance | undefined>;
  /** Saves the theme as Settings, Appearance does, and resolves with the appearance it saved. */
  choose: (theme: string) => Promise<Appearance>;
};

const appearanceOf = (stdout: string) => {
  try {
    return parseAppearance(JSON.parse(stdout));
  } catch {
    // Anything but one line of JSON is not an appearance.
    return undefined;
  }
};

/** Visor's appearance through `visor durable appearance`; `read` runs the CLI and returns what it printed. */
export const backendAppearance = (read = readDurableCli): AppearanceClient => ({
  read: async () => {
    try {
      return appearanceOf(await read(['appearance']));
    } catch {
      // Visor isn't installed or running, which leaves the CLI in One Dark.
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
  /** The owner's appearance, once Visor has answered. */
  appearance?: Appearance;
  /** Counts the appearances worn, so a read that started before the latest can be told stale. */
  revision: number;
  apply: (appearance: Appearance) => void;
};

/** The theme the CLI wears: the owner's, from Visor, or One Dark until Visor answers. */
export const useThemeStore = create<ThemeState>()((set, get) => ({
  revision: 0,
  apply: (appearance) => {
    wearColors(cliColors(resolveTheme(appearance)));
    set({ appearance, revision: get().revision + 1 });
  },
}));

/**
 * Reads the owner's appearance and wears it, unless another was worn while it was being read, such
 * as the theme just saved from the picker, which is newer than anything the read could bring.
 */
export const refreshAppearance = async (client: AppearanceClient) => {
  const started = useThemeStore.getState().revision;
  const appearance = await client.read();
  const { revision, apply } = useThemeStore.getState();

  if (appearance && revision === started) apply(appearance);
};

/** The theme the owner chose, or One Dark when Visor hasn't said. */
export const currentTheme = (appearance?: Appearance) =>
  appearance ? resolveTheme(appearance) : DEFAULT_THEME;

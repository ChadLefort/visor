import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { AUTO_THEME, autoTheme, BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { useEffect } from 'react';

import { currentTheme, useThemeStore } from './appearance';
import { wearTheme } from './colors';

const wearCurrent = () => wearTheme(currentTheme(useThemeStore.getState()));

export const useThemeChoices = () => {
  const { appearance: client } = useApp();
  const appearance = useThemeStore((state) => state.appearance);
  const scheme = useThemeStore((state) => state.scheme);
  const { toast } = useToast();
  const chosen = appearance?.theme ?? AUTO_THEME;

  const choices = [
    { id: AUTO_THEME, label: 'Auto', theme: autoTheme(scheme), detail: 'follows the terminal' },
    ...[...BUILT_IN_THEMES, ...(appearance?.custom ?? [])].map((theme) => ({
      id: theme.id,
      label: theme.name,
      theme,
      detail: theme.scheme,
    })),
  ].map((choice) => ({ ...choice, current: choice.id === chosen }));

  useEffect(() => wearCurrent, []);

  return {
    choices,
    chosen,
    answering: appearance !== undefined,
    choose: (id: string) =>
      client
        .choose(id)
        .then(useThemeStore.getState().apply, () =>
          toast('Visor could not save the theme. Is it running?', 'error'),
        ),
    preview: (id: string) => {
      const reached = choices.find((choice) => choice.id === id);

      if (reached) wearTheme(reached.theme);
      else wearCurrent();
    },
  };
};

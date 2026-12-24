import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { AUTO_THEME, autoTheme, BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';
import { useEffect } from 'react';

import { currentTheme, useThemeStore } from './appearance';
import { cliColors, wearTheme } from './colors';

const SWATCHES = ['primary', 'blue', 'success', 'warn', 'error', 'purple'] as const;

const Swatches = ({ theme }: { theme: Theme }) => {
  const colors = cliColors(theme);

  return SWATCHES.map((swatch) => (
    <span key={swatch} fg={colors[swatch]}>
      ●
    </span>
  ));
};

export const ThemeList = () => {
  const { appearance: client } = useApp();
  const appearance = useThemeStore((state) => state.appearance);
  const { toast } = useToast();
  const scheme = useThemeStore((state) => state.scheme);
  const chosen = appearance?.theme ?? AUTO_THEME;

  const choices = [
    { id: AUTO_THEME, label: 'Auto', theme: autoTheme(scheme), detail: 'follows the terminal' },
    ...[...BUILT_IN_THEMES, ...(appearance?.custom ?? [])].map((theme) => ({
      id: theme.id,
      label: theme.name,
      theme,
      detail: theme.scheme,
    })),
  ];

  useEffect(() => () => wearTheme(currentTheme(useThemeStore.getState())), []);

  const choose = (id: string) =>
    client
      .choose(id)
      .then(useThemeStore.getState().apply, () =>
        toast('Visor could not save the theme. Is it running?', 'error'),
      );

  return (
    <Picker
      title="Theme"
      about={appearance ? 'Changes the app too' : 'Visor is not answering, so none can be saved'}
      items={choices.map(({ id, label, theme, detail }) => ({
        id,
        label,
        mark: <Swatches theme={theme} />,
        detail,
        current: id === chosen,
        run: () => void choose(id),
      }))}
      initial={chosen}
      empty=""
      onReach={({ id }) => {
        const reached = choices.find((item) => item.id === id);

        if (reached) wearTheme(reached.theme);
      }}
    />
  );
};

import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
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
  const chosen = currentTheme(appearance);
  const themes = [...BUILT_IN_THEMES, ...(appearance?.custom ?? [])];

  useEffect(() => () => wearTheme(currentTheme(useThemeStore.getState().appearance)), []);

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
      items={themes.map((theme) => ({
        id: theme.id,
        label: theme.name,
        mark: <Swatches theme={theme} />,
        detail: theme.scheme,
        current: theme.id === chosen.id,
        run: () => void choose(theme.id),
      }))}
      initial={chosen.id}
      empty=""
      onReach={({ id }) => {
        const theme = themes.find((item) => item.id === id);

        if (theme) wearTheme(theme);
      }}
    />
  );
};

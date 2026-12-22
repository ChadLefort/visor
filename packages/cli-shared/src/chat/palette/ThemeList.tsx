import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { cliColors, useHex, wearColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { useEffect } from 'react';

import { Picker } from './Picker';

export const ThemeList = () => {
  const hex = useHex();
  const { appearance: client } = useApp();
  const appearance = useThemeStore((state) => state.appearance);
  const { toast } = useToast();
  const chosen = currentTheme(appearance);
  const themes = [...BUILT_IN_THEMES, ...(appearance?.custom ?? [])];

  useEffect(
    () => () => wearColors(cliColors(currentTheme(useThemeStore.getState().appearance))),
    [],
  );

  const choose = (id: string) =>
    client
      .choose(id)
      .then(useThemeStore.getState().apply, () =>
        toast('Visor could not save the theme.', 'error'),
      );

  return (
    <Picker
      title="Theme"
      items={themes.map((theme) => ({
        id: theme.id,
        label: theme.name,
        detail: theme.scheme,
        mark: <span fg={hex.success}>{theme.id === chosen.id ? icons.checkmark : ' '}</span>,
        run: () => void choose(theme.id),
      }))}
      initial={chosen.id}
      empty=""
      onReach={({ id }) => {
        const theme = themes.find((item) => item.id === id);

        if (theme) wearColors(cliColors(theme));
      }}
    />
  );
};

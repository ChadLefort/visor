import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { wearTheme } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { useEffect } from 'react';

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
        toast('Visor could not save the theme.', 'error'),
      );

  return (
    <Picker
      title="Theme"
      about="Changes the app too"
      items={themes.map((theme) => ({
        id: theme.id,
        label: theme.name,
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

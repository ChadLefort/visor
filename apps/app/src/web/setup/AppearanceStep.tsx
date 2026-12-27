import { BUILT_IN_THEMES, DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { FC } from 'react';

import { ThemeGrid } from '~/web/settings/appearance/AppearanceSettings';
import { WindowSettings } from '~/web/settings/appearance/WindowSettings';
import { pickTheme, useAppearance, useSaveAppearance, useThemeSync } from '~/web/themes/apply';
import '~/web/settings/assets/settings.css';

export const AppearanceStep: FC = () => {
  useThemeSync();

  const loaded = useAppearance();
  const appearance = loaded ?? DEFAULT_APPEARANCE;
  const save = useSaveAppearance();

  return (
    <>
      <ThemeGrid
        themes={[...BUILT_IN_THEMES, ...appearance.custom]}
        value={appearance.theme}
        isDisabled={!loaded}
        onChange={(id) => pickTheme(save, id)}
      />
      <WindowSettings />
    </>
  );
};

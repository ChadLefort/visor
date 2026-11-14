import { BUILT_IN_THEMES, DEFAULT_APPEARANCE, resolveTheme } from '@visor/shared/appearance/themes';
import type { FC } from 'react';

import { ThemeGrid } from '@/web/settings/appearance/AppearanceSettings';
import { WindowSettings } from '@/web/settings/appearance/WindowSettings';
import { pickTheme, useAppearance, useSaveAppearance, useThemeSync } from '@/web/themes/apply';
import '@/web/settings/assets/settings.css';

// A theme, and in the Mac app how see-through the window is. Both apply and save as they change,
// apart from the setup draft, so the rest of setup already looks the way the owner picked.
export const AppearanceStep: FC = () => {
  useThemeSync();

  const loaded = useAppearance();
  const appearance = loaded ?? DEFAULT_APPEARANCE;
  const save = useSaveAppearance();

  return (
    <>
      <ThemeGrid
        themes={[...BUILT_IN_THEMES, ...appearance.custom]}
        value={resolveTheme(appearance).id}
        isDisabled={!loaded}
        onChange={(id) => pickTheme(save, id)}
      />
      <WindowSettings />
    </>
  );
};

import { DEFAULT_APPEARANCE, readableColor, resolveTheme } from '@visor/shared/appearance/themes';

import { useAppearance } from '@/web/themes/apply';

import type { Readable } from './calendar-style';

/** Makes a calendar's own color readable on the theme on screen, as the theme's colors are. */
export const useReadable = (): Readable => {
  const theme = resolveTheme(useAppearance() ?? DEFAULT_APPEARANCE);

  return (color) => readableColor(color, theme);
};

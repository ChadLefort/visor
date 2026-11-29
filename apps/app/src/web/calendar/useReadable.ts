import { DEFAULT_APPEARANCE, readableColor, resolveTheme } from '@visor/shared/appearance/themes';

import { useAppearance } from '~/web/themes/apply';

import type { Readable } from './calendar-style';

export const useReadable = (): Readable => {
  const theme = resolveTheme(useAppearance() ?? DEFAULT_APPEARANCE);

  return (color) => readableColor(color, theme);
};

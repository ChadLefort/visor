import { readableColor } from '@visor/shared/appearance/themes';

import { useTheme } from '~/web/themes/apply';

import type { Readable } from './calendar-style';

export const useReadable = (): Readable => {
  const theme = useTheme();

  return (color) => readableColor(color, theme);
};

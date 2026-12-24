import type { Scheme } from '@visor/shared/appearance/themes';

import { useMediaQuery } from '../responsive/media-query';

export const SYSTEM_LIGHT = '(prefers-color-scheme: light)';

export const systemScheme = (): Scheme =>
  typeof matchMedia === 'function' && matchMedia(SYSTEM_LIGHT).matches ? 'light' : 'dark';

export const useSystemScheme = (): Scheme => (useMediaQuery(SYSTEM_LIGHT) ? 'light' : 'dark');

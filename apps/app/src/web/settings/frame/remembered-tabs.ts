import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';

import { useRememberedCount } from '~/web/settings/remembered-counts';

export const REMEMBERED_TABS = 'frame:tabs';

export const useRememberedTabs = () =>
  useRememberedCount(REMEMBERED_TABS, DEFAULT_FRAME_LAYOUT.tabs.length);

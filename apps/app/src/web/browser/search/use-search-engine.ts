import { searchEngineOf } from '@visor/shared/browser/search-engine';

import { useDashboardPart } from '~/web/data/dashboard';
import { showSetting, usePendingSettings } from '~/web/settings/setting-changes';
import { useSettings } from '~/web/settings/useSettings';

const useSavedEngine = () => {
  const browser = useDashboardPart((dashboard) => dashboard.browser).data;
  const settings = useSettings(false).data?.settings;

  return browser ? browser.searchEngine : settings?.searchEngine;
};

export const useSearchEngine = () =>
  searchEngineOf(showSetting(useSavedEngine(), 'searchEngine', usePendingSettings()));

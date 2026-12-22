import { searchEngineOf } from '@visor/shared/browser/search-engine';

import { useSavedBrowser } from '~/web/browser/settings/saved-browser';
import { showSetting, usePendingSettings } from '~/web/settings/setting-changes';

export const useSearchEngine = () =>
  searchEngineOf(
    showSetting(useSavedBrowser()?.searchEngine, 'searchEngine', usePendingSettings()),
  );

import { settingsDashboardParts } from '@visor/shared/home/dashboard';

import { useDashboardPart } from '~/web/data/dashboard';
import { useSettings } from '~/web/settings/useSettings';

export const useSavedBrowser = () => {
  const browser = useDashboardPart((dashboard) => dashboard.browser).data;
  const settings = useSettings(false).data?.settings;

  return browser ?? (settings && settingsDashboardParts(settings).browser);
};

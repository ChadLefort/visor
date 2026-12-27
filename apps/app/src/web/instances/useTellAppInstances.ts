import { useEffect } from 'react';

import { useSettings } from '~/web/settings/useSettings';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';

export const useTellAppInstances = () => {
  const saved = useDesktopBridge()?.instancesSaved;
  const settings = useSettings().data?.settings;
  const { instances, instanceName, instanceColor, instanceIcon } = settings ?? {};

  useEffect(() => {
    saved?.();
  }, [saved, instances, instanceName, instanceColor, instanceIcon]);
};

import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useRef } from 'react';

import {
  cachedSidebarWidths,
  subscribeSidebarCommits,
  syncSidebarWidths,
} from '~/web/preferences/sidebar-widths';
import { useAppearance, useSaveAppearance } from '~/web/themes/apply';

export const useSidebarWidthSync = () => {
  const appearance = useAppearance();
  const { mutate, mutateAsync } = useSaveAppearance();
  const initialized = useRef(false);
  const loaded = appearance !== undefined;
  const navigation = appearance?.sidebarWidths?.navigation;
  const details = appearance?.sidebarWidths?.details;

  useEffect(() => {
    if (!loaded) return;

    return subscribeSidebarCommits((side, width, release) => {
      void mutateAsync((saved) => ({
        ...saved,
        sidebarWidths: {
          navigation: SIDEBAR_LIMITS.navigation.default,
          details: SIDEBAR_LIMITS.details.default,
          ...saved.sidebarWidths,
          [side]: width,
        },
      })).then(release, (error: unknown) => {
        toast.error("Couldn't save the sidebar width", { error });
        release();
      });
    });
  }, [loaded, mutateAsync]);

  useEffect(() => {
    if (!loaded) return;

    if (!initialized.current && navigation === undefined && details === undefined) {
      const cached = cachedSidebarWidths();

      if (cached) {
        initialized.current = true;
        mutate((saved) => ({ ...saved, sidebarWidths: saved.sidebarWidths ?? cached }));

        return;
      }
    }

    initialized.current = true;
    syncSidebarWidths({
      navigation: navigation ?? SIDEBAR_LIMITS.navigation.default,
      details: details ?? SIDEBAR_LIMITS.details.default,
    });
  }, [loaded, navigation, details, mutate]);
};

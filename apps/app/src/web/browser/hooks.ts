import { useQueryClient } from '@tanstack/react-query';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { useEffect } from 'react';

import { useGoneConversations } from '~/web/archive/archive';

import { useOwnProfileKeys } from './profiles';
import { viewHandlers } from './tabs';
import { syncDesktopBrowsers } from './views';

export const useDesktopBrowserSync = (desktop: boolean, dashboard?: Dashboard) => {
  const client = useQueryClient();
  const profileKeys = useOwnProfileKeys();
  const gone = useGoneConversations(desktop ? profileKeys : []);

  useEffect(() => {
    if (!desktop || !dashboard) return;

    syncDesktopBrowsers(
      conversationsOf(dashboard),
      viewHandlers(client),
      [...(dashboard.projects ?? []), ...(dashboard.refusedProjects ?? [])].map(({ path }) => path),
      gone,
    );
  }, [desktop, dashboard, client, gone]);
};

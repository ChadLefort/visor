import type { QueryClient } from '@tanstack/react-query';
import type { useNavigate } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { ITEM_PATHS } from '@visor/shared/navigation/web-shell';

import { cachedConversation } from '~/web/archive/archive';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { itemView } from '~/web/router/workspace-state';

type Navigate = ReturnType<typeof useNavigate>;

export const openConversation = (navigate: Navigate, client: QueryClient, key: string) => {
  const view = itemView(
    client.getQueryData<Dashboard>(DASHBOARD_KEY),
    key,
    undefined,
    cachedConversation(client, key),
  );

  void navigate({ to: ITEM_PATHS[view], params: { key } });
};

import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { taskNoticeIds } from '@visor/shared/notices';

import type { FeatureContext } from '@/server/runtime/feature-context';

/**
 * Which notices are out comes from the dashboard read, which reuses the tickets that haven't
 * changed. An archived or snoozed conversation has none, so the dashboard needn't carry it.
 */
export const createNoticeContext = (
  store: FeatureContext,
  dashboard: () => Promise<Pick<Dashboard, 'tickets' | 'chats'>>,
) => ({
  ...store,
  live: async () => new Set(taskNoticeIds(conversationsOf(await dashboard()))),
});

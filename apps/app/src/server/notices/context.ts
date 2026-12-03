import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { taskNoticeIds } from '@visor/shared/notifications/notices';

import type { FeatureContext } from '~/server/runtime/feature-context';

import type { DismissalSync } from './dismissal-sync';

/**
 * Which notices are out comes from the dashboard read, which reuses the tickets that haven't
 * changed. An archived or snoozed conversation has none, so the dashboard needn't carry it.
 */
export const createNoticeContext = (
  store: FeatureContext,
  dashboard: () => Promise<Pick<Dashboard, 'tickets' | 'chats'>>,
  dismissals: DismissalSync,
) => ({
  ...store,
  live: async () => new Set(taskNoticeIds(conversationsOf(await dashboard()))),
  dismissals,
});

export type NoticeContext = ReturnType<typeof createNoticeContext>;

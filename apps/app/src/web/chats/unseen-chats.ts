import { isArchived } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';

/** Other chats that finished something the owner hasn't seen, which a phone's title counts. */
export const unseenChats = (dashboard: Dashboard | undefined, current: string) =>
  (dashboard?.chats ?? []).filter(
    (chat) => chat.key !== current && chat.unseenCompletion && !isArchived(chat),
  ).length;

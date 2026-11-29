import { isArchived } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';

export const unseenChats = (dashboard: Dashboard | undefined, current: string) =>
  (dashboard?.chats ?? []).filter(
    (chat) => chat.key !== current && chat.unseenCompletion && !isArchived(chat),
  ).length;

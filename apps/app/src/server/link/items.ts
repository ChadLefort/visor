import type { Dashboard } from '@visor/shared/dashboard';
import { type LinkedItem } from '@visor/shared/link';
import { isChatKind, needsOwner } from '@visor/shared/types';

import { frameReadable } from '@/server/frame/readable';

// What another linked instance's sidebar shows from here: what needs the owner or is working,
// and nothing archived. A chat its wall frame may show says so.
export const linkedItems = (dashboard: Dashboard): LinkedItem[] =>
  [...dashboard.tickets, ...(dashboard.chats ?? [])]
    .filter(
      (item) =>
        !item.archivedAt && (item.snoozedUntil || needsOwner(item) || item.status === 'running'),
    )
    .map((item) => {
      const {
        key,
        summary,
        status,
        kind,
        provider,
        updatedAt,
        unseenCompletion,
        question,
        remoteWaiting,
        snoozedUntil,
        origin,
        repliedThere,
      } = item;

      return {
        key,
        summary,
        status,
        ...(isChatKind(kind) ? { kind } : {}),
        ...(provider ? { provider } : {}),
        ...(unseenCompletion ? { unseenCompletion } : {}),
        ...(question ? { question } : {}),
        ...(remoteWaiting ? { remoteWaiting } : {}),
        ...(snoozedUntil ? { snoozedUntil } : {}),
        ...(origin ? { origin } : {}),
        ...(repliedThere ? { repliedThere } : {}),
        ...(frameReadable(item) ? { readable: true as const } : {}),
        updatedAt,
      };
    });

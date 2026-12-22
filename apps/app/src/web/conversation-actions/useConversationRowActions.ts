import { taskForRemoval } from '@visor/shared/chats/removal';
import type { Ticket } from '@visor/shared/chats/ticket';
import { isPinned } from '@visor/shared/home/pins';
import { use, useState } from 'react';

import { archiveMenuItem, useArchiveConversations } from '~/web/archive/archive';
import { useDashboardPart } from '~/web/data/dashboard';
import { usePrefetchSnapshot } from '~/web/data/snapshots';
import { snoozeMenuItem, useSnoozeConversation } from '~/web/notifications/snooze';
import { moveMenuItems } from '~/web/order/order-drag';
import { pinMenuItem, useSetPin } from '~/web/pins/hooks';
import { useDashboardView } from '~/web/router/workspace-state';
import { RowOrderContext } from '~/web/sections/row-order';

export const useConversationRowActions = (ticket: Ticket, selected: boolean) => {
  const [removing, setRemoving] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [view, setView] = useDashboardView();
  const prefetch = usePrefetchSnapshot(ticket.key);
  const setPin = useSetPin();
  const snooze = useSnoozeConversation();
  const archive = useArchiveConversations();
  const order = use(RowOrderContext);
  const pin = { kind: 'item', key: ticket.key } as const;

  // Removing a local task also removes its run, so it cannot silently start over.
  const { data: row } = useDashboardPart((dashboard) => ({
    pinned: isPinned(dashboard, pin),
    task: taskForRemoval(ticket, dashboard.localTasks),
  }));

  return {
    removing,
    setRemoving,
    snoozing,
    setSnoozing,
    snooze,
    task: row?.task,
    prefetch,
    pin: pinMenuItem(Boolean(row?.pinned), pin, setPin.mutate),
    snoozeItem: snoozeMenuItem(ticket, snooze.mutate, () => setSnoozing(true), snooze.isPending),
    archiveItem: archiveMenuItem(ticket, archive.mutate, archive.isPending),
    move: moveMenuItems(order?.step(ticket.key)),
    onRemoved: () => {
      if (selected) setView(view);
    },
  };
};

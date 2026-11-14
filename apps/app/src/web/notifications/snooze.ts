import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { isSnoozed } from '@visor/shared/notices';
import type { SnoozeRequest } from '@visor/shared/snooze';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { hc } from 'hono/client';
import { AlarmClock, AlarmClockOff } from 'lucide-react';

import type { NoticesApp } from '@/server/notices/route';
import { refreshDashboard, updateConversation } from '@/web/data/update-dashboard';

const api = hc<NoticesApp>('/api');

const snoozeOne = (input: SnoozeRequest) => call(api.conversations.snooze.$post({ json: input }));

type SnoozeAnswer = Awaited<ReturnType<typeof snoozeOne>>;

// Each answer goes straight into its row, so the list moves without reading the dashboard again.
const showSnoozed = (client: QueryClient, { key, snoozedUntil }: SnoozeAnswer) =>
  updateConversation(client, key, ({ snoozedUntil: _snoozedUntil, ...item }): Ticket =>
    snoozedUntil ? { ...item, snoozedUntil } : item,
  );

export const useSnoozeConversation = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: snoozeOne,
    onSuccess: (answer) => {
      showSnoozed(client, answer);

      return refreshDashboard(client, { streamed: true });
    },
  });
};

/**
 * Snoozes or wakes several conversations at once. A failure reads the dashboard again, since the
 * others may have landed.
 */
export const useSnoozeConversations = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (requests: readonly SnoozeRequest[]) => Promise.all(requests.map(snoozeOne)),
    onSuccess: (answers) => {
      for (const answer of answers) showSnoozed(client, answer);
    },
    onSettled: (_answers, error) => refreshDashboard(client, { streamed: !error }),
  });
};

export const snoozeMenuItem = (
  ticket: Pick<Ticket, 'key' | 'snoozedUntil'>,
  setSnooze: (request: SnoozeRequest) => void,
  openPicker: () => void,
  pending = false,
): ContextMenuItem => {
  if (isSnoozed(ticket))
    return {
      id: 'unsnooze',
      label: 'Unsnooze',
      icon: AlarmClockOff,
      isDisabled: pending,
      onAction: () => setSnooze({ key: ticket.key, seconds: null }),
    };

  return {
    id: 'snooze',
    label: 'Snooze',
    icon: AlarmClock,
    isDisabled: pending,
    onAction: openPicker,
  };
};

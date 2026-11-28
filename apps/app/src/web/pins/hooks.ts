import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { type Pin, samePin } from '@visor/shared/pins';
import { call } from '@visor/ui/api';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { hc } from 'hono/client';
import { Pin as PinIcon, PinOff } from 'lucide-react';

import type { PinsApp } from '~/server/pins/route';
import { refreshDashboard, updateDashboard } from '~/web/data/update-dashboard';

const api = hc<PinsApp>('/api');

const writePin = (input: { pin: Pin; pinned: boolean }) => call(api.pins.$post({ json: input }));

/** Pins or unpins one chat, ticket or project; the sidebar shows the change at once. */
export const useSetPin = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: writePin,
    onSuccess: (pins) => {
      updateDashboard(client, (dashboard) => ({ ...dashboard, pins }));
    },
  });
};

/**
 * Pins or unpins several items at once. The backend commits them one after another, but each answer
 * holds the pins as of its own write, so the dashboard reloads to show them all, or what did change.
 */
export const useSetPins = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: ({ pins, pinned }: { pins: readonly Pin[]; pinned: boolean }) =>
      Promise.all(pins.map((pin) => writePin({ pin, pinned }))),
    onSettled: () => refreshDashboard(client),
  });
};

/** The chats and tickets in Pinned, which their own lists leave out so each shows once. */
export const pinnedKeys = (pins: readonly Pin[] | undefined) =>
  new Set((pins ?? []).flatMap((pin) => (pin.kind === 'item' ? [pin.key] : [])));

/** What an empty list says: nothing matches, the rest are pinned above, or there's nothing yet. */
export const emptyListText = (noun: string, filtered: boolean, pinned: number) => {
  if (filtered) return `No matching ${noun}.`;

  return pinned ? `No other ${noun}.` : `No ${noun} yet.`;
};

export const isPinned = (dashboard: Dashboard | undefined, pin: Pin) =>
  Boolean(dashboard?.pins?.some((existing) => samePin(existing, pin)));

export const pinMenuItem = (
  pinned: boolean,
  pin: Pin,
  setPin: ReturnType<typeof useSetPin>['mutate'],
): ContextMenuItem => ({
  id: 'pin',
  label: pinned ? 'Unpin' : 'Pin',
  icon: pinned ? PinOff : PinIcon,
  onAction: () => setPin({ pin, pinned: !pinned }),
});

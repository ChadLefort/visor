import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { DISMISSAL_WORDS, needDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import type {
  NeedDismissal,
  NeedDismissalMode,
  NeedDismissalsRequest,
} from '@visor/shared/needs-you/needs-you-dismissals';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { call } from '@visor/ui/api';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';
import { BellOff, EyeOff } from 'lucide-react';

import type { NoticesApp } from '~/server/notices/route';
import { updateDashboard } from '~/web/data/update-dashboard';

const api = hc<NoticesApp>('/api');

const writeDismissals = (json: NeedDismissalsRequest) => call(api.needs.dismissals.$post({ json }));

const showDismissals = (client: QueryClient, needDismissals: NeedDismissal[]) =>
  updateDashboard(client, (dashboard) => ({ ...dashboard, needDismissals }));

export const useWriteDismissals = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: writeDismissals,
    onSuccess: (needDismissals) => showDismissals(client, needDismissals),
  });
};

// Undo outlives the row and the menu that dismissed it, so it writes without their mutation.
const undoDismissal = (client: QueryClient, key: string) => {
  writeDismissals({ remove: [key] }).then(
    (needDismissals) => showDismissals(client, needDismissals),
    (error: unknown) =>
      toast.error("Couldn't undo the dismissal", {
        error,
        action: { label: 'Try again', onPress: () => undoDismissal(client, key) },
      }),
  );
};

const dismissFailed =
  (
    client: QueryClient,
    dismissal: NonNullable<NeedDismissalsRequest['add']>[number],
    title: string,
  ) =>
  (error: unknown) =>
    toast.error(title, {
      id: dismissal.key,
      error,
      retry: () => {
        void writeDismissals({ add: [dismissal] }).then(
          (needDismissals) => showDismissals(client, needDismissals),
          dismissFailed(client, dismissal, title),
        );
      },
    });

export const useDismissNeed = () => {
  const client = useQueryClient();
  const write = useWriteDismissals();

  // Each row's news shares its key, so a failure takes the place of that row's toast, not a second.
  const dismiss = (item: NeedsYouItem, mode: NeedDismissalMode) => {
    const dismissal = needDismissal(item, mode, { now: Date.now(), timeZone: localTimeZone() });

    write.mutate(
      { add: [dismissal] },
      {
        onSuccess: () =>
          toast.show(DISMISSAL_WORDS[mode].done, {
            id: dismissal.key,
            detail: item.title,
            action: { label: 'Undo', onPress: () => undoDismissal(client, dismissal.key) },
          }),
        onError: dismissFailed(
          client,
          dismissal,
          `Couldn't ${DISMISSAL_WORDS[mode].failed} ${item.title}`,
        ),
      },
    );
  };

  return { dismiss };
};

export const needMenu = (
  item: NeedsYouItem,
  dismiss: (item: NeedsYouItem, mode: NeedDismissalMode) => void,
): ContextMenuSections => [
  [
    {
      id: 'dismiss',
      label: DISMISSAL_WORDS.dismiss.menu,
      icon: EyeOff,
      onAction: () => dismiss(item, 'dismiss'),
    },
    {
      id: 'mute',
      label: DISMISSAL_WORDS.mute.menu,
      icon: BellOff,
      onAction: () => dismiss(item, 'mute'),
    },
  ],
];

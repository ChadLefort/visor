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

type Failure = { title: string; id?: string };

// oxlint-disable-next-line visor/comments -- TanStack Query drops a mutate call's callbacks once its row is gone
const saveDismissals = async (
  client: QueryClient,
  json: NeedDismissalsRequest,
  failure: Failure,
): Promise<boolean> => {
  try {
    showDismissals(client, await writeDismissals(json));

    return true;
  } catch (error) {
    toast.error(failure.title, {
      id: failure.id,
      error,
      retry: () => void saveDismissals(client, json, failure),
    });

    return false;
  }
};

export const useDismissNeed = () => {
  const client = useQueryClient();

  const dismiss = async (item: NeedsYouItem, mode: NeedDismissalMode) => {
    const dismissal = needDismissal(item, mode, { now: Date.now(), timeZone: localTimeZone() });
    const { key: id } = dismissal;
    const { done, failed } = DISMISSAL_WORDS[mode];

    const saved = await saveDismissals(
      client,
      { add: [dismissal] },
      { title: `Couldn't ${failed} ${item.title}`, id },
    );

    if (!saved) return;

    toast.show(done, {
      id,
      detail: item.title,
      action: {
        label: 'Undo',
        onPress: () =>
          void saveDismissals(client, { remove: [id] }, { title: "Couldn't undo the dismissal" }),
      },
    });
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

import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import {
  type NeedDismissal,
  needDismissal,
  type NeedDismissalMode,
  type NeedDismissalsRequest,
} from '@visor/shared/needs-you-dismissals';
import { call } from '@visor/ui/api';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { toast } from '@visor/ui/toast';
import { hc } from 'hono/client';
import { BellOff, EyeOff } from 'lucide-react';
import { useEffect, useRef } from 'react';

import type { NoticesApp } from '~/server/notices/route';
import { updateDashboard } from '~/web/data/update-dashboard';
import { browserTimeZone } from '~/web/shared/time-zone';

const api = hc<NoticesApp>('/api');

const writeDismissals = (json: NeedDismissalsRequest) => call(api.needs.dismissals.$post({ json }));

const showDismissals = (client: QueryClient, needDismissals: NeedDismissal[]) =>
  updateDashboard(client, (dashboard) => ({ ...dashboard, needDismissals }));

/** Adds and removes dismissals on every device; the rows they hide leave at once. */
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

// A dismissal that didn't save says so on its row's toast, and Try again writes it once more.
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
      retry: () =>
        writeDismissals({ add: [dismissal] }).then(
          (needDismissals) => showDismissals(client, needDismissals),
          dismissFailed(client, dismissal, title),
        ),
    });

const MODE_TEXT: Record<NeedDismissalMode, { menu: string; done: string; failed: string }> = {
  dismiss: { menu: 'Dismiss', done: 'Dismissed', failed: 'dismiss' },
  mute: { menu: "Don't suggest this", done: 'Not suggesting', failed: 'stop suggesting' },
};

/** Dismisses or mutes a row and offers Undo. */
export const useDismissNeed = () => {
  const client = useQueryClient();
  const write = useWriteDismissals();

  // Each row's news shares its key, so a failure takes the place of that row's toast, not a second.
  const dismiss = (item: NeedsYouItem, mode: NeedDismissalMode) => {
    const dismissal = needDismissal(item, mode, { now: Date.now(), timeZone: browserTimeZone() });

    write.mutate(
      { add: [dismissal] },
      {
        onSuccess: () =>
          toast.show(MODE_TEXT[mode].done, {
            id: dismissal.key,
            detail: item.title,
            action: { label: 'Undo', onPress: () => undoDismissal(client, dismissal.key) },
          }),
        onError: dismissFailed(
          client,
          dismissal,
          `Couldn't ${MODE_TEXT[mode].failed} ${item.title}`,
        ),
      },
    );
  };

  return { dismiss };
};

// Long enough for every source to have answered after a load or a refetch.
const PRUNE_DELAY_MS = 2000;
const MAX_REMOVALS = 1000;

/**
 * Removes `stale`, the dismissals that no longer hide anything, once it holds still, so a row that
 * left and comes back saying the same shows again. Each key goes once while its write is out.
 */
export const usePruneDismissals = (stale: readonly string[]) => {
  const { mutate } = useWriteDismissals();
  const sent = useRef(new Set<string>());
  const keys = stale.join('\n');

  useEffect(() => {
    if (!keys) return;

    const timer = setTimeout(() => {
      const fresh = keys
        .split('\n')
        .filter((key) => !sent.current.has(key))
        .slice(0, MAX_REMOVALS);

      if (!fresh.length) return;

      for (const key of fresh) sent.current.add(key);

      mutate(
        { remove: fresh },
        { onSettled: () => fresh.forEach((key) => sent.current.delete(key)) },
      );
    }, PRUNE_DELAY_MS);

    return () => clearTimeout(timer);
  }, [keys, mutate]);
};

/** A Needs you row's right-click menu. */
export const needMenu = (
  item: NeedsYouItem,
  dismiss: (item: NeedsYouItem, mode: NeedDismissalMode) => void,
): ContextMenuSections => [
  [
    {
      id: 'dismiss',
      label: MODE_TEXT.dismiss.menu,
      icon: EyeOff,
      onAction: () => dismiss(item, 'dismiss'),
    },
    {
      id: 'mute',
      label: MODE_TEXT.mute.menu,
      icon: BellOff,
      onAction: () => dismiss(item, 'mute'),
    },
  ],
];

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** How Show dismissed says a dismissal lasts. */
export const dismissalText = ({ mode, until }: NeedDismissal) => {
  if (mode === 'mute') return 'Not suggesting';

  return until ? `Dismissed until ${day.format(Date.parse(until))}` : 'Dismissed until it changes';
};

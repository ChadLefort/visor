import { useMutationState, useQueryClient } from '@tanstack/react-query';
import {
  type FrameSettingsUpdate,
  FrameSettingsUpdateSchema,
  type FrameSettingsView,
} from '@visor/shared/frame';
import { call, errorText } from '@visor/ui/api';
import { toast } from '@visor/ui/toast';
import * as z from 'zod/mini';

import { useOptimisticChanges, usePendingChanges } from '@/web/shared/useOptimisticChanges';

import { FRAME_KEY, frameApi, useFrameSettings } from './frame-hooks';

const FRAME_CHANGES = [...FRAME_KEY, 'save'] as const;

const FrameChangeSchema = z.object({
  update: FrameSettingsUpdateSchema,
  /** What the change did, like "Photos show shuffled.", for the toast that offers Undo. */
  done: z.optional(z.string()),
  undo: z.optional(FrameSettingsUpdateSchema),
});

type FrameChange = z.infer<typeof FrameChangeSchema>;

// Only the latest change can be undone: each one's toast takes the place of the one before.
const UNDO_TOAST = 'frame-change';

/** The view with an update applied, as the server will answer it. */
export const applyUpdate = (
  view: FrameSettingsView,
  { source, ...update }: FrameSettingsUpdate,
): FrameSettingsView => {
  const { source: _source, ...immich } = view.immich;

  return {
    ...view,
    ...update,
    immich: source === undefined ? view.immich : { ...immich, ...(source ? { source } : {}) },
  };
};

const shownView = (view: FrameSettingsView, pending: readonly FrameChange[]) =>
  pending.reduce((shown, change) => applyUpdate(shown, change.update), view);

/** The update that puts back what `update` changes. */
export const undoOf = (view: FrameSettingsView, update: FrameSettingsUpdate) => {
  const undo: FrameSettingsUpdate = {};

  if (update.source !== undefined) undo.source = view.immich.source ?? null;

  if (update.brightness !== undefined) undo.brightness = view.brightness;

  if (update.photoSeconds !== undefined) undo.photoSeconds = view.photoSeconds;

  if (update.photoOrder !== undefined) undo.photoOrder = view.photoOrder;

  if (update.night !== undefined) undo.night = view.night;

  if (update.layout !== undefined) undo.layout = view.layout;

  return undo;
};

/** Settings, Frame as it shows: what the server last said, with the changes still saving over it. */
export const useShownFrame = () => {
  const settings = useFrameSettings();
  const pending = usePendingChanges(FRAME_CHANGES, FrameChangeSchema);

  return { settings, view: settings.data && shownView(settings.data, pending) };
};

/**
 * Saves each choice as it's made, one at a time in order: the view changes at once, goes back with
 * an error toast if the save is refused, and the frame follows. Once a change with `done` saves,
 * its toast offers Undo.
 */
export const useFrameChange = () => {
  const client = useQueryClient();

  const { pending, push } = useOptimisticChanges({
    mutationKey: FRAME_CHANGES,
    schema: FrameChangeSchema,
    send: ({ update }: FrameChange) => call(frameApi.$post({ json: update })),
    confirm: async (queryClient, { done, undo }, saved: FrameSettingsView) => {
      await queryClient.cancelQueries({ queryKey: FRAME_KEY, exact: true });
      queryClient.setQueryData(FRAME_KEY, saved);

      if (done && undo)
        toast.show(done, {
          id: UNDO_TOAST,
          action: { label: 'Undo', onPress: () => push({ update: undo }) },
        });
    },
    failed: () => 'save that change to the frame',
    refresh: (queryClient) => queryClient.invalidateQueries({ queryKey: FRAME_KEY, exact: true }),
  });

  return (update: FrameSettingsUpdate, done?: string) => {
    const saved = client.getQueryData<FrameSettingsView>(FRAME_KEY);

    if (!saved || !done) return push({ update });

    push({ update, done, undo: undoOf(shownView(saved, pending), update) });
  };
};

/** What the header says about saving: saving now, the last save's failure, or that it saved. */
export const useFrameSaveState = (savedText: string) => {
  const states = useMutationState({
    filters: { mutationKey: FRAME_CHANGES },
    select: (mutation) => mutation.state,
  });

  const last = states.at(-1);

  if (!last) return undefined;

  if (states.some((state) => state.status === 'pending'))
    return { tone: 'saving' as const, text: 'Saving…' };

  if (last.status === 'error')
    return {
      tone: 'error' as const,
      text: `Not saved. ${errorText(last.error)}`,
    };

  return { tone: 'saved' as const, text: savedText };
};

import { persistedStore } from '@visor/ui/state/persisted';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';
import type { FC } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { inInstanceFrame } from '~/web/instances/frame';

import { useRunningUpdate } from './update-hooks';

// oxlint-disable-next-line visor/comments -- the Windows app closes for its own update, and another window opens after it
const awaiting = persistedStore({
  key: 'visor:updates:awaiting',
  defaults: { outcome: false },
  schema: z.object({ outcome: z.optional(z.boolean()) }),
});

export const UpdateOutcome: FC = () => {
  const awaited = useStore(awaiting, ({ outcome }) => outcome);
  const updates = useRunningUpdate(awaited);

  useEffect(() => {
    if (!updates || inInstanceFrame()) return;

    if (updates.running) {
      awaiting.setState({ outcome: true });

      return;
    }

    if (!awaiting.getState().outcome) return;

    awaiting.setState({ outcome: false });

    const { complete, title, detail } = updates.summary;

    toast[complete ? 'success' : 'warning'](title, { detail, stays: true });
  }, [updates]);

  return null;
};

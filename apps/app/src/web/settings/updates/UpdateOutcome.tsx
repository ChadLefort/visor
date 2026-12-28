import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';
import type { FC } from 'react';
import { useStore } from 'zustand';

import { inInstanceFrame } from '~/web/instances/frame';

import { awaitedOutcome, outcomeIsDue } from './awaited-outcome';
import { useRunningUpdate } from './update-hooks';

export const UpdateOutcome: FC = () => {
  const since = useStore(awaitedOutcome, (state) => state.since);
  const { data: updates, dataUpdatedAt } = useRunningUpdate(since > 0);

  useEffect(() => {
    if (!since || !updates || updates.running || dataUpdatedAt < since || inInstanceFrame()) return;

    awaitedOutcome.setState({ since: 0 });

    if (!outcomeIsDue(since)) return;

    const { complete, title, detail } = updates.summary;

    toast[complete ? 'success' : 'warning'](title, { detail, stays: true });
  }, [since, updates, dataUpdatedAt]);

  return null;
};

import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useRef } from 'react';
import type { FC } from 'react';

import { inInstanceFrame } from '~/web/instances/frame';

import { useRunningUpdate } from './update-hooks';

export const UpdateOutcome: FC = () => {
  const updates = useRunningUpdate();
  const wasRunning = useRef(false);

  useEffect(() => {
    if (!updates || inInstanceFrame()) return;

    if (wasRunning.current && !updates.running) {
      const { complete, title, detail } = updates.summary;

      toast[complete ? 'success' : 'warning'](title, { detail, stays: true });
    }

    wasRunning.current = updates.running;
  }, [updates]);

  return null;
};

import { focusManager } from '@tanstack/react-query';
import { useEffect } from 'react';

import { inInstanceFrame, useChildFrameActive, useFrameCoversHost } from './frame';

export const useHostPaused = () => {
  const hostCovered = useFrameCoversHost();
  const childActive = useChildFrameActive();
  const paused = inInstanceFrame() ? !childActive : hostCovered;

  useEffect(() => {
    if (!paused) return;

    focusManager.setFocused(false);

    return () => focusManager.setFocused(undefined);
  }, [paused]);

  return paused;
};

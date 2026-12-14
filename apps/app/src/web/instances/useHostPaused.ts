import { focusManager } from '@tanstack/react-query';
import { useEffect } from 'react';

import { inInstanceFrame, useChildFrameActive, useFramedInstance, warmFrameCovers } from './frame';

/**
 * Whether the app is hidden behind another instance it frames. Its queries count as unfocused
 * meanwhile, so intervals stop, and catch up once when it shows again; its streams close.
 */
export const useHostPaused = () => {
  const hostCovered = warmFrameCovers(useFramedInstance());
  const childActive = useChildFrameActive();
  const paused = inInstanceFrame() ? !childActive : hostCovered;

  useEffect(() => {
    if (!paused) return;

    focusManager.setFocused(false);

    return () => focusManager.setFocused(undefined);
  }, [paused]);

  return paused;
};

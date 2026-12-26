import { useRenderer } from '@opentui/react';
import { useCallback, useSyncExternalStore } from 'react';

import { showsImages } from './eye-image';
import { cellAspectRatio } from './mark-image';

const useTerminalChanges = () => {
  const renderer = useRenderer();

  return useCallback(
    (changed: () => void) => {
      renderer.on('capabilities', changed);
      renderer.on('resize', changed);

      return () => {
        renderer.off('capabilities', changed);
        renderer.off('resize', changed);
      };
    },
    [renderer],
  );
};

export const useShowsImages = () => {
  const renderer = useRenderer();

  return useSyncExternalStore(useTerminalChanges(), () =>
    showsImages(renderer.capabilities, Boolean(renderer.resolution)),
  );
};

export const useCellAspect = () => {
  const renderer = useRenderer();

  return useSyncExternalStore(useTerminalChanges(), () =>
    cellAspectRatio(renderer.resolution, renderer.terminalWidth, renderer.terminalHeight),
  );
};

import { useEffect } from 'react';

import { askFrameForInsets, framedInsets, inInstanceFrame } from './frame';

/** A page framed by another instance's app takes that app's insets, since a frame's are always zero. */
export const useFrameInsets = () => {
  useEffect(() => {
    if (!inInstanceFrame()) return;

    const root = document.documentElement;

    const onMessage = (event: MessageEvent) => {
      const insets = event.source === window.parent ? framedInsets(event.data) : undefined;

      if (!insets) return;

      for (const [side, value] of Object.entries(insets)) {
        root.style.setProperty(`--frame-safe-${side}`, `${value}px`);
      }
    };

    window.addEventListener('message', onMessage);
    askFrameForInsets();

    return () => window.removeEventListener('message', onMessage);
  }, []);
};

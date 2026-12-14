import { useEffect } from 'react';

import {
  askFrameForInsets,
  framedActive,
  framedInsets,
  inInstanceFrame,
  setChildFrameActive,
} from './frame';

/** A page framed by another instance's app takes that app's insets, since a frame's are always zero. */
export const useFrameInsets = () => {
  useEffect(() => {
    if (!inInstanceFrame()) return;

    const root = document.documentElement;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;

      const active = framedActive(event.data);

      if (active !== undefined) {
        setChildFrameActive(active);

        return;
      }

      const insets = framedInsets(event.data);

      if (!insets) return;

      for (const [side, value] of Object.entries(insets)) {
        root.style.setProperty(`--frame-safe-${side}`, `${value}px`);
      }
    };

    window.addEventListener('message', onMessage);
    askFrameForInsets();

    return () => {
      window.removeEventListener('message', onMessage);
      setChildFrameActive(true);
    };
  }, []);
};

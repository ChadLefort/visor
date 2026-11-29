import { useRef, useState } from 'react';
import type { RefObject } from 'react';

/** How far a scroll goes before the heading moves, so a nudge or iOS's bounce doesn't flap it. */
const THRESHOLD_PX = 12;

/** A scroll this soon after a touch, a wheel or a key is the owner's, coasting included. */
const OWN_SCROLL_MS = 1000;

/**
 * A phone's conversation heading slides away as the owner scrolls the transcript down and comes back
 * as they scroll up, or reach the top. Only their own scrolls move it: a reply the transcript
 * follows, or older messages loading, leave it where it is.
 */
export const useHidingHeading = (viewport: RefObject<HTMLDivElement | null>, enabled: boolean) => {
  const [hidden, setHidden] = useState(false);
  const from = useRef(0);
  const touched = useRef(-Infinity);

  const onScroll = () => {
    const view = viewport.current;

    if (!enabled || !view) return;

    const top = view.scrollTop;

    if (top <= 0) {
      from.current = 0;
      setHidden(false);

      return;
    }

    // Past the end, iOS is bouncing back.
    if (top > view.scrollHeight - view.clientHeight) return;

    if (performance.now() - touched.current > OWN_SCROLL_MS) {
      from.current = top;

      return;
    }

    const moved = top - from.current;

    if (Math.abs(moved) < THRESHOLD_PX) return;

    from.current = top;
    setHidden(moved > 0);
  };

  return {
    hidden: enabled && hidden,
    onScroll,
    onInput: () => {
      touched.current = performance.now();
    },
  };
};

import { type RefObject, useEffect, useEffectEvent } from 'react';

import { observeEach, sizeOf } from '@/web/shared/remembered-heights';

const CARD = '[data-board-card]';

/**
 * Each of `board`'s columns' cards' heights, in order, given to `keep` as they land and whenever one
 * comes, moves, leaves or changes height, like when the web font arrives. A board remembers them so
 * the next visit's card bones are as tall.
 */
export const useCardHeights = (
  board: RefObject<HTMLElement | null>,
  keep: (heights: number[][]) => void,
) => {
  const onHeights = useEffectEvent(keep);

  useEffect(() => {
    const element = board.current;

    if (!element) return;

    const measure = () =>
      onHeights(
        [...element.querySelectorAll('.board-column')].map((column) =>
          [...column.querySelectorAll(CARD)].map((card) => sizeOf(card)),
        ),
      );

    const resized = new ResizeObserver(measure);

    // A lane's cards render after the lane does, so each new one is watched as it arrives.
    const watch = () => {
      observeEach(resized, element.querySelectorAll(CARD));
      measure();
    };

    const changed = new MutationObserver(watch);

    changed.observe(element, { childList: true, subtree: true });
    watch();

    return () => {
      changed.disconnect();
      resized.disconnect();
    };
  }, [board]);
};

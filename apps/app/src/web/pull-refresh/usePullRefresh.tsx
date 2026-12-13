import { useQueryClient } from '@tanstack/react-query';
import { PULL_REFRESH } from '@visor/brand/loading-ring';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

import { PullRing } from './PullRing';
import type { Pull } from './PullRing';

type Gap = Pick<Pull, 'top' | 'left' | 'width' | 'host'>;

const SLOP = 10;

const scrolls = (element: Element) => {
  const { overflowY } = getComputedStyle(element);

  return overflowY === 'auto' || overflowY === 'scroll';
};

const ownsTouch = (container: HTMLElement, target: EventTarget | null) => {
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    if (node === container) return scrolls(container) && container.scrollTop <= 0;

    if (scrolls(node)) return false;
  }

  return false;
};

const gapOf = (container: HTMLElement): Gap => {
  const { top, left, width } = container.getBoundingClientRect();

  return { top, left, width, host: container.ownerDocument.body };
};

export const usePullRefresh = (scroller: RefObject<HTMLElement | null>) => {
  const phone = useIsMobile();
  const client = useQueryClient();
  const [pull, setPull] = useState<Pull>();

  useEffect(() => {
    const container = scroller.current;

    if (!phone || !container) return;

    let start: { x: number; y: number } | undefined;
    let pulling = false;
    let gap: Gap | undefined;
    let distance = 0;

    const onStart = (event: TouchEvent) => {
      const [touch] = event.touches;

      start =
        event.touches.length === 1 && touch && ownsTouch(container, event.target)
          ? { x: touch.clientX, y: touch.clientY }
          : undefined;
      pulling = false;
      gap = start === undefined ? undefined : gapOf(container);
      distance = 0;
    };

    const onMove = (event: TouchEvent) => {
      const [touch] = event.touches;

      if (start === undefined || !gap || !touch) return;

      if (container.scrollTop > 0) {
        start = undefined;
        setPull((current) => (current?.refreshing ? current : undefined));

        return;
      }

      const across = touch.clientX - start.x;
      const down = touch.clientY - start.y;

      if (!pulling) {
        if (Math.hypot(across, down) < SLOP) return;

        if (down <= Math.abs(across)) {
          start = undefined;

          return;
        }

        pulling = true;
        start = { x: touch.clientX, y: touch.clientY };
      }

      distance = Math.min(PULL_REFRESH.reach, Math.max(0, touch.clientY - start.y));

      if (distance > 0 && event.cancelable) event.preventDefault();

      const shown = gap;

      setPull((current) =>
        current?.refreshing ? current : { ...shown, distance, refreshing: false },
      );
    };

    const refresh = async () => {
      setPull((current) => current && { ...current, refreshing: true });

      await client.refetchQueries({ type: 'active' });
      setPull(undefined);
    };

    const onEnd = (event: TouchEvent) => {
      if (start === undefined) return;

      start = undefined;

      if (event.type === 'touchend' && distance >= PULL_REFRESH.trigger) {
        void refresh();
      } else {
        setPull((current) => (current?.refreshing ? current : undefined));
      }
    };

    container.addEventListener('touchstart', onStart, { passive: true });
    container.addEventListener('touchmove', onMove, { passive: false });
    container.addEventListener('touchend', onEnd);
    container.addEventListener('touchcancel', onEnd);

    return () => {
      container.removeEventListener('touchstart', onStart);
      container.removeEventListener('touchmove', onMove);
      container.removeEventListener('touchend', onEnd);
      container.removeEventListener('touchcancel', onEnd);
    };
  }, [phone, scroller, client]);

  return pull && <PullRing pull={pull} />;
};

import { EARLIER_SCROLL } from '@visor/shared/chats/conversation';
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

export type Earlier = { more: boolean; loading: boolean; error?: unknown; show: () => void };

export const EARLIER_PLACEHOLDER = 'data-earlier-placeholder';

const near = (element: HTMLElement) =>
  element.scrollTop <
  Math.max(element.clientHeight * EARLIER_SCROLL.nearScreens, EARLIER_SCROLL.nearPixels);

// The placeholders say more is coming, so once any of them shows, it is.
const placeholderShows = (element: HTMLElement) =>
  element.scrollTop <
  (element.querySelector<HTMLElement>(`[${EARLIER_PLACEHOLDER}]`)?.offsetHeight ?? 0);

export const useEarlierScroll = (
  viewportRef: RefObject<HTMLDivElement | null>,
  first: string | undefined,
  earlier: Earlier,
) => {
  const loading = useRef<{ first?: string; fromBottom: number }>(undefined);
  const lastTop = useRef(0);
  const idle = earlier.more && !earlier.loading && !earlier.error;

  useLayoutEffect(() => {
    const element = viewportRef.current;

    if (!loading.current || loading.current.first === first || !element) return;

    element.scrollTop = element.scrollHeight - loading.current.fromBottom;
    loading.current = undefined;
  }, [viewportRef, first]);

  const show = () => {
    const element = viewportRef.current;

    if (element) loading.current = { first, fromBottom: element.scrollHeight - element.scrollTop };

    earlier.show();
  };

  const askIfShown = useEffectEvent(() => {
    const element = viewportRef.current;

    if (element && placeholderShows(element)) show();
  });

  // A transcript too short to scroll, or one already at its top, has no scroll left to ask with.
  // A frame later, so a conversation that just opened is at its latest message first.
  useEffect(() => {
    if (!idle) return;

    const frame = requestAnimationFrame(askIfShown);

    return () => cancelAnimationFrame(frame);
  }, [idle]);

  const onScroll = () => {
    const element = viewportRef.current;

    if (!element) return;

    const up = element.scrollTop < lastTop.current;

    lastTop.current = element.scrollTop;

    if (loading.current) loading.current.fromBottom = element.scrollHeight - element.scrollTop;

    if (idle && ((up && near(element)) || placeholderShows(element))) show();
  };

  return { ...earlier, show, onScroll };
};

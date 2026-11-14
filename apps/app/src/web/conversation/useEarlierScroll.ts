import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';

export type Earlier = { more: boolean; loading: boolean; error?: unknown; show: () => void };

/** Marks the placeholders at the top of the transcript for messages still to come. */
export const EARLIER_PLACEHOLDER = 'data-earlier-placeholder';

/**
 * How far from the top a reader scrolling up is when the page above is asked for: two screens, or
 * this many pixels on a short one, so it has usually landed before they get there.
 */
const NEAR_SCREENS = 2;
const NEAR_PIXELS = 1600;

const near = (element: HTMLElement) =>
  element.scrollTop < Math.max(element.clientHeight * NEAR_SCREENS, NEAR_PIXELS);

// The placeholders say more is coming, so once any of them shows, it is.
const placeholderShows = (element: HTMLElement) =>
  element.scrollTop <
  (element.querySelector<HTMLElement>(`[${EARLIER_PLACEHOLDER}]`)?.offsetHeight ?? 0);

/**
 * Older messages load by themselves as the reader nears the top, and arrive above, so the reader
 * stays as far from the bottom as they are when they land, wherever they've scrolled to meanwhile.
 */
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

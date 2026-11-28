import { useRouter } from '@tanstack/react-router';
import { isEditable } from '@visor/ui/vim/keys';
import {
  type Dispatch,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
  type WheelEvent,
} from 'react';

import { markAppScroll } from '~/web/shared/layout/scroll-activity';

import { atLatest, OUTLINE_ANCHOR, outlineLocation } from './outline';
import { TOOL_BATCH } from './tools/tool-batches';

// Following is the owner's to stop, and only the owner's: a wheel, finger or key that takes the
// transcript up, focus moving into earlier output, or any scroll off the end the page didn't make,
// like dragging the scrollbar or finding in the page. Output folding and growing, or coming and
// going, or the router putting back an old place, never stop it, and a wheel's small nudge is
// pinned straight back.

const BACK_KEYS = ['ArrowUp', 'PageUp', 'Home'];

/**
 * How far the wheel pulls up, in one go, before it's reading back. A trackpad's fingers can nudge
 * a pixel or two up as they lift after scrolling down; that isn't leaving.
 */
const WHEEL_SLACK = 10;

/** How long a wheel's nudge, too small to stop following, takes to scroll. */
const NUDGE_MS = 300;

/**
 * How long after elements come or go a scroll off the end is still the page's own. A reply that
 * settles swaps its streamed copy for the kept one, and a picked reply's buttons go as its message
 * arrives: laid out in between, the view is clamped up, and then everything is the size it was.
 */
const SETTLE_MS = 200;

/** How far a finger slides before it's a drag rather than a tap. */
const TOUCH_SLOP = 10;

type Location = { atBottom: boolean; active: string };

type Follow = {
  /** Pinned to the latest output. */
  on: boolean;
  /** The transcript as it was last pinned or scrolled, to tell what moved it since. */
  last: { top: number; height: number; clientHeight: number };
  /** When elements last came or went, in the transcript or around it. */
  changedAt: number;
  /** How far the wheel has pulled up since it last went down, and when it last nudged. */
  pull: number;
  nudgedAt: number;
  /** A pointer is down in the transcript, so what it focuses is the click's to decide. */
  pressing: boolean;
  /** Where a finger started, and its highest point since, as dragging down from there is up. */
  touch?: { x: number; y: number };
};

// While following, the position is ours: the browser's scroll anchoring would move the view up as
// the oldest messages leave. Reading earlier, anchoring keeps what's read in place.
const setFollowing = (element: HTMLElement, follow: RefObject<Follow>, on: boolean) => {
  Object.assign(follow.current, on ? { on, pull: 0 } : { on });
  element.style.overflowAnchor = on ? 'none' : '';
};

/** Whether `target` is in earlier output, rather than the latest at the end of the transcript. */
const inEarlier = (element: HTMLElement, target: Element) => {
  const content = element.firstElementChild;

  return (
    content !== null &&
    content.getBoundingClientRect().bottom - target.getBoundingClientRect().bottom > 48
  );
};

const fromEnd = (element: HTMLElement) =>
  element.scrollHeight - element.scrollTop - element.clientHeight;

const atEnd = (element: HTMLElement) => fromEnd(element) < 1;

// Whether moving up from `target` scrolls the transcript, rather than something inside it that can
// still go up or keeps its scrolling to itself, or a transcript already at its top.
const scrollsUp = (target: EventTarget | null, viewport: HTMLElement) => {
  for (
    let element = target instanceof Element ? target : null;
    element && element !== viewport;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element);

    if (!/auto|scroll/.test(style.overflowY) || element.scrollHeight <= element.clientHeight)
      continue;

    if (element.scrollTop > 0 || style.overscrollBehaviorY !== 'auto') return false;
  }

  return viewport.scrollTop > 0;
};

// One reading of where the reader is: at the latest output, both the button and the outline say so.
const synchronize = (
  element: HTMLDivElement,
  follow: RefObject<Follow>,
  setLocation: Dispatch<SetStateAction<Location>>,
) => {
  const top = element.getBoundingClientRect().top;
  const anchors = Array.from(element.querySelectorAll<HTMLElement>(`[${OUTLINE_ANCHOR}]`));
  const latest = follow.current.on || atLatest(element);

  const next = {
    atBottom: latest,
    active: outlineLocation(
      anchors,
      (anchor) => anchor.getBoundingClientRect().top - top,
      32,
      latest,
    ),
  };

  setLocation((previous) =>
    previous.atBottom === next.atBottom && previous.active === next.active ? previous : next,
  );
};

// Pinning is our own move, which the tap guard knows as that. WebKit can leave the view past the
// end when its box grows, as when a question's options go and the composer comes back, and keeps it
// there, blank below the latest output, until the next scroll; the end is the most it can be.
const pin = (
  element: HTMLDivElement,
  follow: RefObject<Follow>,
  setLocation: Dispatch<SetStateAction<Location>>,
) => {
  const { last } = follow.current;

  const resized =
    element.scrollHeight !== last.height || element.clientHeight !== last.clientHeight;

  if ((follow.current.on && !atEnd(element)) || (resized && fromEnd(element) <= -1)) {
    markAppScroll(element);
    element.scrollTop = element.scrollHeight;
  }

  follow.current.last = {
    top: element.scrollTop,
    height: element.scrollHeight,
    clientHeight: element.clientHeight,
  };
  synchronize(element, follow, setLocation);
};

// Opening something earlier keeps it in view; opening the latest output keeps following it, and
// closing anything leaves following as it was. Decided before it opens and the observer pins.
const holdEarlierOpen = (
  element: HTMLDivElement,
  target: EventTarget | null,
  follow: RefObject<Follow>,
) => {
  const toggle =
    target instanceof Element ? target.closest(`summary, [${TOOL_BATCH}] > button`) : null;

  const details = toggle?.parentElement;

  if (!toggle || !details) return;

  const opening =
    details instanceof HTMLDetailsElement
      ? !details.open
      : toggle.getAttribute('aria-expanded') === 'false';

  if (opening && inEarlier(element, details)) setFollowing(element, follow, false);
};

const useReadingEarlier = (
  viewport: RefObject<HTMLDivElement | null>,
  follow: RefObject<Follow>,
) => {
  useEffect(() => {
    const element = viewport.current;

    if (!element) return;

    const onClick = (event: MouseEvent) => holdEarlierOpen(element, event.target, follow);

    const onPointerDown = () => {
      follow.current.pressing = true;
    };

    const onPointerUp = () => {
      follow.current.pressing = false;
    };

    // Tabbing, or a screen reader moving, to something earlier is reading it. The browser scrolls
    // it into view after this.
    const onFocusIn = ({ target }: FocusEvent) => {
      if (
        !follow.current.pressing &&
        target instanceof Element &&
        target !== element &&
        inEarlier(element, target)
      )
        setFollowing(element, follow, false);
    };

    element.addEventListener('click', onClick, true);
    element.addEventListener('focusin', onFocusIn);
    element.addEventListener('pointerdown', onPointerDown);
    addEventListener('pointerup', onPointerUp);
    addEventListener('pointercancel', onPointerUp);

    return () => {
      element.removeEventListener('click', onClick, true);
      element.removeEventListener('focusin', onFocusIn);
      element.removeEventListener('pointerdown', onPointerDown);
      removeEventListener('pointerup', onPointerUp);
      removeEventListener('pointercancel', onPointerUp);
    };
  }, [viewport, follow]);
};

const useFollowOnResize = (
  viewport: RefObject<HTMLDivElement | null>,
  follow: RefObject<Follow>,
  setLocation: Dispatch<SetStateAction<Location>>,
) => {
  const router = useRouter();

  useEffect(() => {
    const element = viewport.current;

    if (!element) return;

    setFollowing(element, follow, follow.current.on);

    // Whatever grew or shrank, the transcript or its box, it pins after layout and before paint.
    const observer = new ResizeObserver(() => pin(element, follow, setLocation));

    observer.observe(element);

    if (element.firstElementChild) observer.observe(element.firstElementChild);

    // What comes and goes around the transcript, like the composer's buttons, resizes its box.
    const changes = new MutationObserver(() => {
      follow.current.changedAt = performance.now();
    });

    changes.observe(element.closest('[data-conversation-panel]') ?? element, {
      childList: true,
      subtree: true,
    });

    // The router puts back where the transcript was when its page was last left, which can be older
    // than what it shows, so it pins again once that's done.
    const restored = router.subscribe('onRendered', () => pin(element, follow, setLocation));

    return () => {
      restored();
      observer.disconnect();
      changes.disconnect();
    };
  }, [router, viewport, follow, setLocation]);
};

const useOwnerScroll = (viewport: RefObject<HTMLDivElement | null>, follow: RefObject<Follow>) => {
  const stopFollowing = () => {
    if (viewport.current) setFollowing(viewport.current, follow, false);
  };

  // Up the transcript itself, and far enough; a mostly sideways swipe or a zoom isn't reading back.
  const onWheel = (event: WheelEvent) => {
    const element = viewport.current;
    const state = follow.current;

    if (!element || event.ctrlKey || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;

    if (event.deltaY > 0) {
      state.pull = 0;

      return;
    }

    if (!scrollsUp(event.target, element)) return;

    // Each nudge is pinned back, so one doesn't add to the next.
    if (event.timeStamp - state.nudgedAt > NUDGE_MS) state.pull = 0;

    // A line or a page at a time is always far enough.
    state.pull +=
      event.deltaMode === event.nativeEvent.DOM_DELTA_PIXEL ? -event.deltaY : WHEEL_SLACK;

    if (state.pull >= WHEEL_SLACK) stopFollowing();
    else state.nudgedAt = event.timeStamp;
  };

  const onTouchStart = (event: TouchEvent) => {
    const touch = event.touches.item(0);

    follow.current.touch =
      touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : undefined;
  };

  // A finger sliding down drags the transcript up.
  const onTouchMove = (event: TouchEvent) => {
    const start = follow.current.touch;
    const touch = event.touches.item(0);

    if (!start || !touch || !viewport.current) return;

    // Swiping up to the end and back down in one go drags down from where it turned.
    start.y = Math.min(start.y, touch.clientY);

    const down = touch.clientY - start.y;

    if (down < TOUCH_SLOP || Math.abs(touch.clientX - start.x) > down) return;

    follow.current.touch = undefined;

    if (scrollsUp(event.target, viewport.current)) stopFollowing();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const element = viewport.current;

    if (!element) return;

    // React Aria cancels the click a keyboard press on a button would make.
    if (event.key === 'Enter' || event.key === ' ') holdEarlierOpen(element, event.target, follow);

    const back = BACK_KEYS.includes(event.key) || (event.key === ' ' && event.shiftKey);

    if (back && !isEditable(event.target) && scrollsUp(event.target, element)) stopFollowing();
  };

  return { stopFollowing, onWheel, onTouchStart, onTouchMove, onKeyDown };
};

/** Stays with new output, and stops only when the owner scrolls back to read. */
export const useConversationScroll = () => {
  const viewport = useRef<HTMLDivElement>(null);

  const follow = useRef<Follow>({
    on: true,
    last: { top: 0, height: 0, clientHeight: 0 },
    changedAt: -Infinity,
    pull: 0,
    nudgedAt: -Infinity,
    pressing: false,
  });

  const [location, setLocation] = useState<Location>({ atBottom: true, active: '' });
  const owner = useOwnerScroll(viewport, follow);

  useFollowOnResize(viewport, follow, setLocation);
  useReadingEarlier(viewport, follow);

  const onScroll = () => {
    const element = viewport.current;

    if (!element) return;

    const { on, last, changedAt, nudgedAt } = follow.current;
    const now = performance.now();

    // With anchoring off while following, the page moves the view off the end only when what it
    // holds changed, as a fold and new output in one frame can, or output swapped for its like.
    // Any other scroll off the end is the owner's, but for a wheel's nudge.
    const changed =
      element.scrollHeight !== last.height ||
      element.clientHeight !== last.clientHeight ||
      now - changedAt < SETTLE_MS;

    const nudged = now - nudgedAt < NUDGE_MS;

    if (on && !atEnd(element) && !changed && !nudged) setFollowing(element, follow, false);
    else if (!on && element.scrollTop > last.top && atLatest(element))
      setFollowing(element, follow, true);

    pin(element, follow, setLocation);
  };

  const jumpToLatest = () => {
    const element = viewport.current;

    if (!element) return;

    setFollowing(element, follow, true);
    pin(element, follow, setLocation);
  };

  const jumpToAnchor = (id: string) => {
    const element = viewport.current;
    const anchor = document.getElementById(id);

    if (!element || !anchor || !element.contains(anchor)) return;

    owner.stopFollowing();
    element.scrollTop +=
      anchor.getBoundingClientRect().top - element.getBoundingClientRect().top - 12;
    synchronize(element, follow, setLocation);
  };

  return { viewport, ...location, ...owner, onScroll, jumpToLatest, jumpToAnchor };
};

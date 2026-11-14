import { Debouncer } from '@tanstack/pacer/debouncer';

export const trackScrollActivity = (root: Document, idleMs = 700) => {
  const idle = new Map<HTMLElement, Debouncer<() => void>>();

  const settle = (element: HTMLElement) =>
    new Debouncer(
      () => {
        element.classList.remove('is-scrolling');
        idle.delete(element);
      },
      { wait: idleMs },
    );

  const onScroll = (event: Event) => {
    const element = event.target === root ? root.scrollingElement : event.target;

    if (!(element instanceof HTMLElement)) return;

    const settling = idle.get(element) ?? settle(element);

    element.classList.add('is-scrolling');
    idle.set(element, settling);
    settling.maybeExecute();
  };

  root.addEventListener('scroll', onScroll, { capture: true, passive: true });

  return () => {
    root.removeEventListener('scroll', onScroll, true);

    for (const [element, settling] of idle) {
      settling.cancel();
      element.classList.remove('is-scrolling');
    }

    idle.clear();
  };
};

// iOS never counts a touch that catches a scrolling list, or one that slides along it, as a tap,
// but React Aria presses whatever a touch lifts over. Those touches end their press here instead,
// so stopping or nudging the sidebar doesn't open the chat under the finger.

/** A list that scrolled this recently is still moving under the finger. */
const MOVING_MS = 150;

/** How far a finger may slide and still tap. */
const SLOP_PX = 10;

/** A scroll this long after a touch is its coasting; later ones are the page's own, like a follow. */
const COAST_MS = 3000;

/** How long after letting go the touch's click still arrives. */
const CLICK_AFTER_MS = 400;

type Point = { id: number; x: number; y: number };

/** What the guard knows, with times in milliseconds. */
export type TapState = {
  scrolled: WeakMap<Element, number>;
  touchedAt: number;
  touch?: Point & { tap: boolean };
  swallowUntil: number;
};

export const tapState = (): TapState => ({
  scrolled: new WeakMap(),
  touchedAt: -Infinity,
  swallowUntil: 0,
});

// Scrolls the app makes itself, like a conversation following its reply, which no finger moved.
const appScrolls = new WeakMap<Element, number>();

/** Notes a scroll the app is about to make, so the tap guard doesn't take it for the owner's. */
export const markAppScroll = (element: Element) => appScrolls.set(element, performance.now());

const scrolledByApp = (element: Element, now: number) =>
  now - (appScrolls.get(element) ?? -Infinity) < MOVING_MS;

export const noteScroll = (state: TapState, element: Element, now: number) => {
  if (state.touch || now - state.touchedAt < COAST_MS) state.scrolled.set(element, now);
};

/** A touch on `path` (the target and its ancestors) taps only if none of them is moving. */
export const touchDown = (state: TapState, point: Point, path: Element[], now: number) => {
  const moving = path.some(
    (element) => now - (state.scrolled.get(element) ?? -Infinity) < MOVING_MS,
  );

  state.touch = { ...point, tap: !moving };
};

export const touchMove = ({ touch }: TapState, { id, x, y }: Point) => {
  if (touch?.id === id && Math.hypot(x - touch.x, y - touch.y) > SLOP_PX) touch.tap = false;
};

/** Whether the lifted touch was a tap; false means its press should end without acting. */
export const touchUp = (state: TapState, id: number, now: number) => {
  const tap = state.touch?.id !== id || state.touch.tap;

  state.touch = state.touch?.id === id ? undefined : state.touch;
  state.touchedAt = now;

  return tap;
};

const ancestors = (target: EventTarget | null) => {
  const path: Element[] = [];

  for (
    let element = target instanceof Element ? target : null;
    element;
    element = element.parentElement
  )
    path.push(element);

  return path;
};

const pointOf = (event: PointerEvent) => ({
  id: event.pointerId,
  x: event.clientX,
  y: event.clientY,
});

// Ends React Aria's press under the finger, so letting go doesn't act on it, and drops the click
// that follows the lift.
const endPress = (state: TapState, event: PointerEvent) => {
  event.target?.dispatchEvent(
    new PointerEvent('pointercancel', {
      bubbles: true,
      pointerId: event.pointerId,
      pointerType: 'touch',
      isPrimary: true,
    }),
  );
  state.swallowUntil = Date.now() + CLICK_AFTER_MS;
};

const swallowClick = (state: TapState, event: MouseEvent) => {
  if (Date.now() > state.swallowUntil) return;

  state.swallowUntil = 0;
  event.preventDefault();
  event.stopPropagation();
};

type Listeners = Partial<{ [K in keyof DocumentEventMap]: (event: DocumentEventMap[K]) => void }>;

// Captured, so each runs before React Aria's own handlers; scrolling stays passive.
const listen = (root: Document, listeners: Listeners) => {
  const entries = Object.entries(listeners) as [string, EventListener][];

  for (const [type, listener] of entries)
    root.addEventListener(type, listener, { capture: true, passive: type === 'scroll' });

  return () => {
    for (const [type, listener] of entries) root.removeEventListener(type, listener, true);
  };
};

const touchListeners = (root: Document, state: TapState): Listeners => ({
  scroll: ({ target }) => {
    const element = target === root ? root.scrollingElement : target;

    const now = performance.now();

    if (element instanceof Element && !scrolledByApp(element, now)) noteScroll(state, element, now);
  },
  pointerdown: (event) => {
    // A lifted touch's click comes before the next touch, so a gesture that sent none, like a
    // caught flick, never leaves this one's click to be eaten.
    state.swallowUntil = 0;

    if (event.pointerType === 'touch' && event.isPrimary)
      touchDown(state, pointOf(event), ancestors(event.target), performance.now());
  },
  pointermove: (event) => {
    if (event.pointerType === 'touch') touchMove(state, pointOf(event));
  },
  pointerup: (event) => {
    if (event.pointerType !== 'touch' || !event.isTrusted) return;

    if (!touchUp(state, event.pointerId, performance.now())) endPress(state, event);
  },
  // iOS ends a pan by cancelling its touch, which leaves no lift to wait for.
  pointercancel: (event) => {
    if (event.pointerType === 'touch' && event.isTrusted)
      touchUp(state, event.pointerId, performance.now());
  },
  click: (event) => swallowClick(state, event),
});

/** Keeps touches that catch or slide along a scrolling list from pressing what's under them. */
export const guardTouchTaps = (root: Document) => listen(root, touchListeners(root, tapState()));

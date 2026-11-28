import { isEditable } from '@visor/ui/vim/keys';

import { overSideScroller } from '~/web/shared/layout/side-scroller';

import { classify, releaseOpens, type SheetSide } from './sheet-swipe';

type Drag = {
  x: number;
  y: number;
  at: number;
  dx: number;
  /** Where the touch started, checked for sideways scrollers only once it turns sideways. */
  path: EventTarget[];
  closing?: boolean;
};

/**
 * Cancels the press a gesture's touch started, so a drag that ends over a button, like a ticket
 * row, doesn't press it. iOS sends no pointercancel once touchmove is prevented, and React Aria
 * listens for one on the document.
 */
export const cancelPress = () =>
  document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));

type TouchHandlers = Record<'start' | 'move' | 'end', (event: TouchEvent) => void>;

/** Follows touches on the target, letting a move stop scrolling. A cancelled touch ends as well. */
export const listenToTouches = (
  target: GlobalEventHandlers,
  { start, move, end }: TouchHandlers,
) => {
  target.addEventListener('touchstart', start, { passive: true });
  target.addEventListener('touchmove', move, { passive: false });
  target.addEventListener('touchend', end);
  target.addEventListener('touchcancel', end);

  return () => {
    target.removeEventListener('touchstart', start);
    target.removeEventListener('touchmove', move);
    target.removeEventListener('touchend', end);
    target.removeEventListener('touchcancel', end);
  };
};

const startDrag = (event: TouchEvent): Drag | undefined => {
  const touch = event.touches[0];

  if (!touch || event.touches.length !== 1 || isEditable(event.target)) return undefined;

  return {
    x: touch.clientX,
    y: touch.clientY,
    at: event.timeStamp,
    dx: 0,
    path: event.composedPath(),
  };
};

// Whether a drag pushes the sheet away, once it has moved far enough to tell. Swiping toward the
// sheet's own edge reads as the other sheet's direction.
const closingDrag = (drag: Drag, dy: number, outward: SheetSide) => {
  const kind = classify(drag.dx, dy, false);

  if (!kind) return undefined;

  const closing = kind === outward && !overSideScroller(drag.path);

  if (closing) cancelPress();

  return closing;
};

/**
 * A ref for an open side sheet that lets a swipe toward its edge push it away. It follows the finger,
 * then closes past 40% of the way or on a flick, or slides back.
 */
export const swipeToClose = (side: SheetSide, close: () => void) => (sheet: HTMLElement | null) => {
  if (!sheet) return;

  let drag: Drag | undefined;
  const outward = side === 'left' ? 'right' : 'left';
  const offset = (dx: number) => (side === 'left' ? Math.min(0, dx) : Math.max(0, dx));

  // Back where it rests, as when a drag ends without closing.
  const settle = () => {
    sheet.style.transition = 'transform 160ms var(--ease-out)';
    sheet.style.transform = '';
  };

  const start = (event: TouchEvent) => {
    // A drag whose touch never ended, like one cut off by a second finger, lets go first.
    if (drag?.closing) settle();

    drag = startDrag(event);
  };

  const move = (event: TouchEvent) => {
    const touch = event.touches[0];

    if (!drag || !touch) return;

    drag.dx = touch.clientX - drag.x;
    drag.closing ??= closingDrag(drag, touch.clientY - drag.y, outward);

    if (!drag.closing) return;

    event.preventDefault();
    sheet.style.transition = 'none';
    sheet.style.transform = `translateX(${offset(drag.dx)}px)`;
  };

  const end = (event: TouchEvent) => {
    if (!drag?.closing) return;

    const pulled = Math.abs(offset(drag.dx));
    const velocity = pulled / Math.max(1, event.timeStamp - drag.at);

    drag = undefined;

    if (!releaseOpens(pulled, sheet.offsetWidth, velocity)) {
      settle();

      return;
    }

    // The closing slide picks up from here.
    sheet.style.setProperty(
      '--sheet-at',
      sheet.style.transform.replace(/^translateX\((.*)\)$/, '$1'),
    );
    close();
  };

  return listenToTouches(sheet, { start, move, end });
};

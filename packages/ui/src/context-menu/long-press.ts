// iOS Safari never sends contextmenu for a long press, so a held touch on something with a menu
// sends one itself, the way Android does: the press is cancelled and the menu opens at the finger.

const HOLD_MS = 500;

/** How long after letting go a held touch's click still arrives. */
const CLICK_AFTER_MS = 400;

/** How far a finger may drift before it counts as a scroll instead of a hold. */
const SLOP_PX = 10;

type Touch = { id: number; x: number; y: number };

type Schedule = (run: () => void, ms: number) => unknown;

export const createHold = (
  onHold: (touch: Touch) => void,
  schedule: Schedule = setTimeout,
  clear: (timer: unknown) => void = (timer) => clearTimeout(timer as number),
) => {
  let held: { touch: Touch; timer: unknown } | undefined;

  const cancel = () => {
    if (held) clear(held.timer);

    held = undefined;
  };

  return {
    down: (touch: Touch) => {
      cancel();
      held = {
        touch,
        timer: schedule(() => {
          held = undefined;
          onHold(touch);
        }, HOLD_MS),
      };
    },
    move: ({ id, x, y }: Touch) => {
      if (held?.touch.id === id && Math.hypot(x - held.touch.x, y - held.touch.y) > SLOP_PX)
        cancel();
    },
    end: (id: number) => {
      if (held?.touch.id === id) cancel();
    },
    /** Whether a touch is still being held, so a browser's own menu can take over. */
    holding: () => held !== undefined,
    cancel,
  };
};

const touchOf = (event: PointerEvent) => ({
  id: event.pointerId,
  x: event.clientX,
  y: event.clientY,
});

/** Opens the menu of anything marked `data-context-menu` on a long press. */
export const listenForLongPress = (document: Document) => {
  let target: Element | undefined;
  let openedAt = 0;
  // The held finger, until it lifts; then how long its click is still swallowed.
  let heldId: number | undefined;
  let swallowUntil = 0;

  const hold = createHold((touch) => {
    if (!target) return;

    // The press under the finger ends here, so letting go doesn't also open the item.
    target.dispatchEvent(
      new PointerEvent('pointercancel', {
        bubbles: true,
        pointerId: touch.id,
        pointerType: 'touch',
        isPrimary: true,
      }),
    );
    openedAt = Date.now();
    heldId = touch.id;
    target.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        composed: true,
        cancelable: true,
        clientX: touch.x,
        clientY: touch.y,
      }),
    );
  });

  const down = (event: PointerEvent) => {
    // The held touch's click comes before any next touch, so a later tap's click goes through.
    if (heldId === undefined) swallowUntil = 0;

    const marked =
      event.target instanceof Element ? event.target.closest('[data-context-menu]') : null;

    if (event.pointerType !== 'touch' || !event.isPrimary || !marked) return;

    // What's actually under the finger, like a row in the file tree's shadow root.
    const [pressed] = event.composedPath();

    target = pressed instanceof Element ? pressed : marked;
    hold.down(touchOf(event));
  };

  const move = (event: PointerEvent) => hold.move(touchOf(event));

  const end = (event: PointerEvent) => {
    hold.end(event.pointerId);

    if (event.pointerId === heldId && event.isTrusted) {
      heldId = undefined;
      swallowUntil = Date.now() + CLICK_AFTER_MS;
    }
  };

  // Letting go sends one click wherever the finger lifts: on the held row, which would open it
  // under the menu, or on the menu that just opened beside the finger, like its Open item. Later
  // taps on the menu go through.
  const click = (event: MouseEvent) => {
    if (heldId === undefined && Date.now() > swallowUntil) return;

    swallowUntil = 0;
    event.preventDefault();
    event.stopPropagation();
  };

  // A browser that sends its own contextmenu, like Chrome on Android, opens the menu just once.
  const native = (event: MouseEvent) => {
    if (!event.isTrusted) return;

    if (hold.holding()) {
      hold.cancel();

      return;
    }

    if (Date.now() - openedAt < 1000) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  // Captured, because React Aria's press handling stops these from bubbling.
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  document.addEventListener('contextmenu', native, true);
  document.addEventListener('click', click, true);

  return () => {
    hold.cancel();
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', end, true);
    document.removeEventListener('pointercancel', end, true);
    document.removeEventListener('contextmenu', native, true);
    document.removeEventListener('click', click, true);
  };
};

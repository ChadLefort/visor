const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const TIMING = { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

// Runs the frames with the element clipped, so what's outside its height stays hidden meanwhile.
const run = (element: HTMLElement, frames: Keyframe[], done?: () => void) => {
  const overflow = element.style.overflow;

  element.style.overflow = 'hidden';

  const animation = element.animate(frames, TIMING);

  const end = () => {
    element.style.overflow = overflow;
    done?.();
  };

  animation.onfinish = end;
  animation.oncancel = end;
};

/** Grows an element from nothing to its height, as an accordion opens. */
export const growOpen = (element: HTMLElement) => {
  if (still()) return;

  run(element, [
    { height: '0px', opacity: 0 },
    { height: `${element.scrollHeight}px`, opacity: 1 },
  ]);
};

/** Shrinks an element to nothing, then runs `done`, which hides it. */
export const shrinkClosed = (element: HTMLElement, done: () => void) => {
  if (still()) {
    done();

    return;
  }

  run(
    element,
    [
      { height: `${element.offsetHeight}px`, opacity: 1 },
      { height: '0px', opacity: 0 },
    ],
    done,
  );
};

/**
 * Runs `change`, then moves the element from the box it had to the one it has now, as a dialog
 * grows to fill the window or shrinks back.
 */
export const morph = (element: Element | null, change: () => void) => {
  const before = element?.getBoundingClientRect();

  change();

  if (!(element instanceof HTMLElement) || !before || still()) return;

  requestAnimationFrame(() => {
    const after = element.getBoundingClientRect();

    if (before.width === after.width && before.height === after.height) return;

    run(element, [
      { width: `${before.width}px`, height: `${before.height}px` },
      { width: `${after.width}px`, height: `${after.height}px` },
    ]);
  });
};

const columns = (element: HTMLElement) =>
  getComputedStyle(element).gridTemplateColumns.split(' ').map(Number.parseFloat);

/**
 * Shows or hides a grid's side column with `apply`, sliding it in or out beside the main one, which
 * gives it room. A grid with other columns too, or none on the page, just changes.
 */
export const slideSideColumn = (selector: string, hide: boolean, apply: () => void) => {
  const grid =
    typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(selector);

  const [main = 0, side = 0, ...more] = grid ? columns(grid) : [];

  if (!grid || more.length || (hide && !side)) {
    apply();

    return;
  }

  if (hide) {
    resize(grid, 'gridTemplateColumns', `${main}px ${side}px`, `${main + side}px 0px`, apply);

    return;
  }

  apply();
  requestAnimationFrame(() => {
    const [shown = 0, added = 0] = columns(grid);

    if (added)
      resize(grid, 'gridTemplateColumns', `${shown + added}px 0px`, `${shown}px ${added}px`);
  });
};

type TypedTransition = (options: { update: () => Promise<void>; types: string[] }) => unknown;

/**
 * Runs `change`, which redraws much of the page at once, under a short crossfade of the whole
 * window, where the browser has view transitions.
 */
export const crossfade = (type: string, change: () => void) => {
  const start = (document as Document & { startViewTransition?: TypedTransition })
    .startViewTransition;

  if (still() || typeof start !== 'function') {
    change();

    return;
  }

  start.call(document, {
    types: [type],
    update: () =>
      new Promise<void>((done) => {
        change();
        // The page redraws on the next frames; the new state is captured after them.
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  });
};

/** Moves one style property from one value to another, then runs `done`. */
export const resize = (
  element: HTMLElement,
  property: 'width' | 'gridTemplateColumns',
  from: string,
  to: string,
  done?: () => void,
) => {
  if (still() || from === to) {
    done?.();

    return;
  }

  run(element, [{ [property]: from }, { [property]: to }], done);
};

/**
 * Opens every native `<details>` the owner opens with the same motion, wherever it is. One open
 * from the start, as the page draws, stays still.
 */
export const animateDetails = () => {
  const pressed = new WeakSet<HTMLDetailsElement>();

  const onClick = (event: Event) => {
    const summary = event.target instanceof Element ? event.target.closest('summary') : null;
    const details = summary?.parentElement;

    if (details instanceof HTMLDetailsElement) pressed.add(details);
  };

  const onToggle = (event: Event) => {
    const details = event.target;

    if (!(details instanceof HTMLDetailsElement) || !pressed.has(details)) return;

    pressed.delete(details);

    if (!details.open) return;

    for (const child of details.children)
      if (child instanceof HTMLElement && child.tagName !== 'SUMMARY') growOpen(child);
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('toggle', onToggle, true);

  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('toggle', onToggle, true);
  };
};

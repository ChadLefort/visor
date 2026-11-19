import type { RefCallback } from 'react';
import { flushSync } from 'react-dom';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const TIMING = { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

/**
 * Runs the frames with the element clipped, so what's outside it stays hidden meanwhile. The last
 * frame holds until `done` has been applied, so nothing flashes between the two.
 */
const run = (element: HTMLElement, frames: Keyframe[], done?: () => void) => {
  const overflow = element.style.overflow;

  element.style.overflow = 'hidden';

  const animation = element.animate(frames, { ...TIMING, fill: 'forwards' });
  let ended = false;

  const end = () => {
    if (ended) return;

    ended = true;

    if (done) flushSync(done);

    animation.cancel();
    element.style.overflow = overflow;
  };

  animation.onfinish = end;
  animation.oncancel = end;
};

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

const frame = ({ left, top, width, height }: Box) => ({
  left: `${left}px`,
  top: `${top}px`,
  width: `${width}px`,
  height: `${height}px`,
});

// Lifts the element out of the page over everything, at `box`; the returned function puts it back.
const lift = (element: HTMLElement, box: Box) => {
  const style = element.style.cssText;

  Object.assign(element.style, {
    position: 'fixed',
    margin: '0',
    zIndex: '60',
    background: 'var(--bg)',
    ...frame(box),
  });

  return () => {
    element.style.cssText = style;
  };
};

const windowBox = (): Box => ({ left: 0, top: 0, width: innerWidth, height: innerHeight });

/** A still copy of `element` in its place, for the page behind something that grows over it. */
const still_copy = (element: Element | null) => {
  if (!(element instanceof HTMLElement)) return () => undefined;

  const box = element.getBoundingClientRect();
  const copy = element.cloneNode(true) as HTMLElement;

  copy.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  Object.assign(copy.style, {
    display: getComputedStyle(element).display,
    position: 'fixed',
    margin: '0',
    zIndex: '59',
    pointerEvents: 'none',
    ...frame(box),
  });
  element.after(copy);

  return () => copy.remove();
};

/**
 * Lifts the element off the page, applies `apply`, the layout that fills the window, and grows it
 * from its place to fill the window in that layout, as Markdown's focus mode opens. `behind` is
 * what the layout hides that showed around it, like the sidebar, held still behind it meanwhile.
 */
export const growOver = (
  element: Element | null,
  apply: () => unknown,
  behind?: Element | null,
) => {
  if (!(element instanceof HTMLElement) || still()) {
    void apply();

    return;
  }

  const from = element.getBoundingClientRect();
  const drop = lift(element, from);
  const release = still_copy(behind ?? null);

  void Promise.resolve(apply()).then(() => {
    const animation = element.animate([frame(from), frame(windowBox())], TIMING);

    animation.onfinish = () => {
      drop();
      release();
    };
    animation.oncancel = animation.onfinish;
  });
};

/**
 * Applies `apply`, the layout the element shrinks back into, then shrinks it from the window onto
 * its place there, over the page drawn behind it, as Markdown's focus mode closes.
 */
export const shrinkBack = (find: () => Element | null, apply: () => unknown) => {
  if (still() || !find()) {
    void apply();

    return;
  }

  const from = windowBox();

  void Promise.resolve(apply()).then(() => {
    const element = find();

    if (!(element instanceof HTMLElement)) return;

    const to = element.getBoundingClientRect();
    const drop = lift(element, from);
    const animation = element.animate([frame(from), frame(to)], { ...TIMING, fill: 'forwards' });

    animation.onfinish = () => {
      animation.cancel();
      drop();
    };
  });
};

/** Grows an element from nothing to its height, as an accordion opens. */
const growOpen = (element: HTMLElement) => {
  if (still()) return;

  run(element, [
    { height: '0px', opacity: 0 },
    { height: `${element.scrollHeight}px`, opacity: 1 },
  ]);
};

/**
 * Changes what a list holds with `change`, like showing more of it or folding it to one row, and
 * moves its height from the old to the new rather than jumping.
 */
export const reflow = (element: Element | null, change: () => void) => {
  if (!(element instanceof HTMLElement) || still()) {
    change();

    return;
  }

  const from = element.offsetHeight;

  flushSync(change);

  const to = element.offsetHeight;

  if (from !== to) run(element, [{ height: `${from}px` }, { height: `${to}px` }]);
};

/** Shrinks an element to nothing, then runs `done`, which hides it. */
const shrinkClosed = (element: HTMLElement, done: () => void) => {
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
 * Opens or closes a section with `set`, its contents found by `find`: closing, they shrink away
 * before they hide; opening, they grow in once they're drawn, before the browser paints them.
 */
export const toggleSection = (
  find: () => Element | null,
  open: boolean,
  set: (open: boolean) => void,
) => {
  if (!open) {
    flushSync(() => set(true));

    const element = find();

    if (element instanceof HTMLElement) growOpen(element);

    return;
  }

  const element = find();

  if (element instanceof HTMLElement) shrinkClosed(element, () => set(false));
  else set(false);
};

/**
 * Moves the element from the box it had, `before`, to the one it has now, both its size and where it
 * sits, as a view grows to fill the window or shrinks back.
 */
export const glide = (element: Element | null, before: DOMRect | undefined) => {
  if (!before || !(element instanceof HTMLElement) || still()) return;

  const after = element.getBoundingClientRect();

  if (
    before.width === after.width &&
    before.height === after.height &&
    before.left === after.left &&
    before.top === after.top
  )
    return;

  // A flex or grid item takes the animated size too, rather than its track's.
  run(element, [
    {
      flex: 'none',
      width: `${before.width}px`,
      height: `${before.height}px`,
      transform: `translate(${before.left - after.left}px, ${before.top - after.top}px)`,
    },
    { flex: 'none', width: `${after.width}px`, height: `${after.height}px`, transform: 'none' },
  ]);
};

/**
 * Applies `change` at once, then glides the element from the box it had to the one it has now,
 * before the browser paints the new box on its own.
 */
export const morph = (element: Element | null, change: () => void) => {
  const before = element?.getBoundingClientRect();

  flushSync(change);
  glide(element, before);
};

const columns = (element: HTMLElement) =>
  getComputedStyle(element).gridTemplateColumns.split(' ').map(Number.parseFloat);

// The side column keeps its full width while its track moves, so its contents slide rather than
// wrap at every width in between.
const holdWidth = (side: Element | null, width: number) => {
  if (!(side instanceof HTMLElement)) return () => undefined;

  const minWidth = side.style.minWidth;

  side.style.minWidth = `${width}px`;

  return () => {
    side.style.minWidth = minWidth;
  };
};

/**
 * Shows or hides a grid's side column with `apply`, sliding it in or out beside the main one, which
 * gives it room. A grid with other columns too, or none, just changes.
 */
export const slideSideColumn = (grid: Element | null, hide: boolean, apply: () => void) => {
  if (!(grid instanceof HTMLElement)) {
    apply();

    return;
  }

  const [main = 0, side = 0, ...more] = columns(grid);

  if (more.length || (hide && !side)) {
    apply();

    return;
  }

  if (hide) {
    const release = holdWidth(grid.lastElementChild, side);

    resize(grid, 'gridTemplateColumns', `${main}px ${side}px`, `${main + side}px 0px`, () => {
      apply();
      release();
    });

    return;
  }

  apply();
  requestAnimationFrame(() => {
    const [shown = 0, added = 0] = columns(grid);

    if (!added) return;

    const release = holdWidth(grid.lastElementChild, added);

    resize(grid, 'gridTemplateColumns', `${shown + added}px 0px`, `${shown}px ${added}px`, release);
  });
};

/**
 * Shows or hides a grid's first column, like a file tree, with `apply`, sliding it in or out from
 * the left edge while the rest gives it room. The column's contents keep their width meanwhile,
 * clipped by the column, so they slide rather than wrap.
 */
export const slideStartColumn = (grid: Element | null, hide: boolean, apply: () => void) => {
  if (!(grid instanceof HTMLElement) || still()) {
    apply();

    return;
  }

  const open = columns(grid);

  if (hide && open.length < 2) {
    apply();

    return;
  }

  // Every column but the last folds to nothing, and the last takes the whole width.
  const folded = (widths: number[]) =>
    [
      ...widths.slice(0, -1).map(() => '0px'),
      `${widths.reduce((sum, width) => sum + width, 0)}px`,
    ].join(' ');

  const opened = (widths: number[]) => widths.map((width) => `${width}px`).join(' ');

  const hold = (widths: number[]) => {
    const pane = grid.firstElementChild;
    const inner = pane?.firstElementChild;

    if (!(pane instanceof HTMLElement) || !(inner instanceof HTMLElement)) return () => undefined;

    const overflow = pane.style.overflow;
    const release = holdWidth(inner, widths[0] ?? 0);

    pane.style.overflow = 'hidden';

    return () => {
      pane.style.overflow = overflow;
      release();
    };
  };

  if (hide) {
    const release = hold(open);

    resize(grid, 'gridTemplateColumns', opened(open), folded(open), () => {
      apply();
      release();
    });

    return;
  }

  flushSync(apply);

  const shown = columns(grid);

  if (shown.length < 2) return;

  const release = hold(shown);

  resize(grid, 'gridTemplateColumns', folded(shown), opened(shown), release);
};

/**
 * Shows or hides a panel beside others in a flex row, like the symbol map, with `apply`, growing its
 * width from nothing or shrinking it away. Its contents keep their width meanwhile, clipped.
 */
export const slidePanel = (find: () => Element | null, hide: boolean, apply: () => void) => {
  if (still()) {
    apply();

    return;
  }

  const hold = (panel: HTMLElement, width: number) => {
    const releases = [...panel.children].map((child) => holdWidth(child, width));

    return () => releases.forEach((release) => release());
  };

  if (hide) {
    const panel = find();

    if (!(panel instanceof HTMLElement)) {
      apply();

      return;
    }

    const width = panel.getBoundingClientRect().width;
    const release = hold(panel, width);

    run(
      panel,
      [
        { width: `${width}px`, flexBasis: `${width}px` },
        { width: '0px', flexBasis: '0px' },
      ],
      () => {
        apply();
        release();
      },
    );

    return;
  }

  flushSync(apply);

  const panel = find();

  if (!(panel instanceof HTMLElement)) return;

  const width = panel.getBoundingClientRect().width;
  const release = hold(panel, width);

  run(
    panel,
    [
      { width: '0px', flexBasis: '0px' },
      { width: `${width}px`, flexBasis: `${width}px` },
    ],
    release,
  );
};

/**
 * Holds an element that motion started outside its owner needs, like a command folding a column:
 * the owner hands it over as its `ref` through `hold` while it's drawn, and `held` reads it.
 */
export const heldElement = () => {
  let held: HTMLElement | null = null;

  const hold: RefCallback<HTMLElement> = (element) => {
    held = element;

    return () => {
      if (held === element) held = null;
    };
  };

  return { hold, held: () => held };
};

/** Moves one style property from one value to another, then runs `done`. */
const resize = (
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

  const contents = (details: HTMLDetailsElement) =>
    [...details.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && child.tagName !== 'SUMMARY',
    );

  const onClick = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const summary = target?.closest('summary');
    const details = summary?.parentElement;

    if (!(details instanceof HTMLDetailsElement)) return;

    // A control inside the summary does its own thing rather than toggling.
    const control = target?.closest('a, button, input, select, textarea, label');

    if (control && control !== summary && summary?.contains(control)) return;

    pressed.add(details);

    // Closing shrinks the contents away first, then shuts it.
    if (!details.open || still()) return;

    const parts = contents(details);

    if (parts.length === 0) return;

    event.preventDefault();
    parts.forEach((part, index) =>
      shrinkClosed(part, () => {
        if (index === parts.length - 1) details.open = false;
      }),
    );
  };

  const onToggle = (event: Event) => {
    const details = event.target;

    if (!(details instanceof HTMLDetailsElement) || !pressed.has(details)) return;

    pressed.delete(details);

    if (!details.open) return;

    // Contents drawn by the details' own toggle handler aren't there yet, so they're measured on the
    // next frame, held shut until then.
    for (const part of contents(details)) {
      const { height, overflow } = part.style;

      part.style.height = '0px';
      part.style.overflow = 'hidden';
      requestAnimationFrame(() => {
        part.style.height = height;
        part.style.overflow = overflow;
        growOpen(part);
      });
    }
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('toggle', onToggle, true);

  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('toggle', onToggle, true);
  };
};

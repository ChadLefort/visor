import type { RefCallback } from 'react';
import { flushSync } from 'react-dom';

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// oxlint-disable-next-line visor/comments -- element.animate() needs literal timing
// The panel timing in packages/design-system/README.md's motion rules. Web Animations take a literal
// duration and easing, so this can't use the CSS motion tokens.
export const PANEL_TIMING = { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

// Hold the final keyframe with fill: 'forwards' until flushSync(done) commits, avoiding a flash.
const run = (element: HTMLElement, frames: Keyframe[], done?: () => void) => {
  const overflow = element.style.overflow;

  element.style.overflow = 'hidden';

  const animation = element.animate(frames, { ...PANEL_TIMING, fill: 'forwards' });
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

const still_copy = (element: Element | null) => {
  if (!(element instanceof HTMLElement)) return () => undefined;

  const box = element.getBoundingClientRect();
  const copy = element.cloneNode(true);

  if (!(copy instanceof HTMLElement)) return () => undefined;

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

export const growOver = (
  element: Element | null,
  apply: () => unknown,
  behind?: Element | null,
) => {
  if (!(element instanceof HTMLElement) || prefersReducedMotion()) {
    void apply();

    return;
  }

  const from = element.getBoundingClientRect();
  const drop = lift(element, from);
  const release = still_copy(behind ?? null);

  void Promise.resolve(apply()).then(() => {
    const animation = element.animate([frame(from), frame(windowBox())], PANEL_TIMING);

    animation.onfinish = () => {
      drop();
      release();
    };
    animation.oncancel = animation.onfinish;
  });
};

export const shrinkBack = (find: () => Element | null, apply: () => unknown) => {
  if (prefersReducedMotion() || !find()) {
    void apply();

    return;
  }

  const from = windowBox();

  void Promise.resolve(apply()).then(() => {
    const element = find();

    if (!(element instanceof HTMLElement)) return;

    const to = element.getBoundingClientRect();
    const drop = lift(element, from);

    const animation = element.animate([frame(from), frame(to)], {
      ...PANEL_TIMING,
      fill: 'forwards',
    });

    animation.onfinish = () => {
      animation.cancel();
      drop();
    };
  });
};

const growOpen = (element: HTMLElement) => {
  if (prefersReducedMotion()) return;

  run(element, [
    { height: '0px', opacity: 0 },
    { height: `${element.scrollHeight}px`, opacity: 1 },
  ]);
};

export const settleHeight = (element: Element | null, from: number) => {
  if (!(element instanceof HTMLElement) || prefersReducedMotion()) return;

  const to = element.offsetHeight;

  if (from !== to) run(element, [{ height: `${from}px` }, { height: `${to}px` }]);
};

export const reflow = (element: Element | null, change: () => void) => {
  if (!(element instanceof HTMLElement) || prefersReducedMotion()) {
    change();

    return;
  }

  const from = element.offsetHeight;

  flushSync(change);
  settleHeight(element, from);
};

const shrinkClosed = (element: HTMLElement, done: () => void) => {
  if (prefersReducedMotion()) {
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

export const glide = (element: Element | null, before: DOMRect | undefined) => {
  if (!before || !(element instanceof HTMLElement) || prefersReducedMotion()) return;

  const after = element.getBoundingClientRect();

  if (
    before.width === after.width &&
    before.height === after.height &&
    before.left === after.left &&
    before.top === after.top
  ) {
    return;
  }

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

    resize(grid, `${main}px ${side}px`, `${main + side}px 0px`, () => {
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

    resize(grid, `${shown + added}px 0px`, `${shown}px ${added}px`, release);
  });
};

const foldedColumns = (widths: number[]) =>
  [
    ...widths.slice(0, -1).map(() => '0px'),
    `${widths.reduce((sum, width) => sum + width, 0)}px`,
  ].join(' ');

const openedColumns = (widths: number[]) => widths.map((width) => `${width}px`).join(' ');

const holdFirstPane = (grid: HTMLElement, widths: number[]) => {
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

export const slideStartColumn = (grid: Element | null, hide: boolean, apply: () => void) => {
  if (!(grid instanceof HTMLElement) || prefersReducedMotion()) {
    apply();

    return;
  }

  const open = columns(grid);

  if (hide && open.length < 2) {
    apply();

    return;
  }

  if (hide) {
    const release = holdFirstPane(grid, open);

    resize(grid, openedColumns(open), foldedColumns(open), () => {
      apply();
      release();
    });

    return;
  }

  flushSync(apply);

  const shown = columns(grid);

  if (shown.length < 2) return;

  const release = holdFirstPane(grid, shown);

  resize(grid, foldedColumns(shown), openedColumns(shown), release);
};

export const slidePanel = (find: () => Element | null, hide: boolean, apply: () => void) => {
  if (prefersReducedMotion()) {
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

const resize = (element: HTMLElement, from: string, to: string, done?: () => void) => {
  if (prefersReducedMotion() || from === to) {
    done?.();

    return;
  }

  run(element, [{ gridTemplateColumns: from }, { gridTemplateColumns: to }], done);
};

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

    const control = target?.closest('a, button, input, select, textarea, label');

    if (control && control !== summary && summary?.contains(control)) return;

    pressed.add(details);

    if (!details.open || prefersReducedMotion()) return;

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

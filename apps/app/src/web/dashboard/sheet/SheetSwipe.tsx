import { useBlocker } from '@tanstack/react-router';
import { isEditable } from '@visor/ui/vim/keys';
import { Search } from 'lucide-react';
import { type RefObject, useEffect, useRef } from 'react';

import { openCommandPalette } from '@/web/commands/CommandPalette';
import { overSideScroller } from '@/web/shared/layout/side-scroller';
import '@/web/commands/assets/command-palette.css';

import { cancelPress, listenToTouches } from './sheet-close';
import { closeOpenSheets, openSheet, sheetTitle } from './sheet-registry';
import {
  classify,
  pullOpens,
  pullProgress,
  releaseOpens,
  type SheetSide,
  sheetWidth,
  startsInside,
} from './sheet-swipe';

type Gesture = {
  x: number;
  y: number;
  at: number;
  onTopbar: boolean;
  /** Where the touch started, checked for sideways scrollers only once it turns sideways. */
  path: EventTarget[];
  kind?: SheetSide | 'palette' | 'none';
  pulled: number;
};

// Something already open, like a sheet, the palette or a menu, keeps the page's gestures off.
const overlayOpen = () => Boolean(document.querySelector('[role="dialog"], .react-aria-Popover'));

const startGesture = (event: TouchEvent): Gesture | undefined => {
  const touch = event.touches[0];
  const target = event.target;

  if (!touch || event.touches.length !== 1 || !(target instanceof Element)) return undefined;

  if (!startsInside(touch.clientX, window.innerWidth) || overlayOpen()) return undefined;

  if (!target.closest('[data-app-shell]') || isEditable(target)) return undefined;

  return {
    x: touch.clientX,
    y: touch.clientY,
    at: event.timeStamp,
    // In a conversation, a phone shows its heading in place of the top bar.
    onTopbar: Boolean(target.closest('[data-topbar], [data-panel-heading]')),
    path: event.composedPath(),
    pulled: 0,
  };
};

// Once the element's running transitions and animations, its children's included, end or stop.
const settled = (element: Element) =>
  Promise.allSettled(element.getAnimations({ subtree: true }).map(({ finished }) => finished));

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

// Each preview's slide back, so a new pull that takes it over keeps it from hiding when that ends.
const returning = new WeakMap<HTMLElement, object>();

const takeOver = (element: HTMLElement) => {
  returning.delete(element);
  delete element.dataset.returning;
};

// Slides the preview back with the transition its CSS sets while returning, then hides it.
const returnAndHide = (element: HTMLElement, slideBack: () => void) => {
  const turn = {};

  returning.set(element, turn);
  element.dataset.returning = 'true';
  slideBack();

  void settled(element).then(() => {
    if (returning.get(element) !== turn) return;

    returning.delete(element);
    element.hidden = true;
    delete element.dataset.returning;
  });
};

// Draws the sheet being pulled out: a panel the sheet's width, following the finger.
const showPull = (preview: HTMLDivElement, side: SheetSide, pulled: number) => {
  const width = sheetWidth(window.innerWidth);

  takeOver(preview);
  preview.hidden = false;
  preview.dataset.side = side;
  preview.style.setProperty('--pull-width', `${width}px`);
  preview.style.setProperty(
    '--pull-shift',
    `${side === 'left' ? pulled - width : width - pulled}px`,
  );
};

const hidePull = (preview: HTMLDivElement, animate: boolean) => {
  if (!animate) {
    preview.hidden = true;

    return;
  }

  returnAndHide(preview, () =>
    preview.style.setProperty('--pull-shift', preview.dataset.side === 'left' ? '-100%' : '100%'),
  );
};

// The palette's search bar during a pull: it drops in from above, growing and fading in with the
// finger. The palette opens from the same place, so the bar seems to become it.
const pullFrame = (dy: number) => {
  const progress = pullProgress(dy);

  return { y: (progress - 1) * 48, scale: 0.92 + 0.08 * progress, opacity: progress };
};

const drawPalettePull = (bar: HTMLDivElement, dy: number) => {
  const frame = pullFrame(dy);

  bar.hidden = false;
  bar.style.setProperty('--pull-y', `${frame.y}px`);
  bar.style.setProperty('--pull-scale', String(frame.scale));
  bar.style.setProperty('--pull-progress', String(frame.opacity));
};

const showPalettePull = (bar: HTMLDivElement, dy: number) => {
  takeOver(bar);
  drawPalettePull(bar, dy);
};

const hidePalettePull = (bar: HTMLDivElement, animate: boolean) => {
  if (!animate) {
    bar.hidden = true;

    return;
  }

  returnAndHide(bar, () => drawPalettePull(bar, 0));
};

// Opens the palette from where the pull left its bar, then forgets that for the next opening.
const openFromPull = (bar: HTMLDivElement, dy: number) => {
  const root = document.documentElement.style;
  const frame = pullFrame(dy);

  root.setProperty('--palette-from-y', `${frame.y}px`);
  root.setProperty('--palette-from-scale', String(frame.scale));
  root.setProperty('--palette-from-opacity', String(frame.opacity));
  openCommandPalette();

  // The bar stays until the palette shows, which React Aria may hold back a few frames.
  let frames = 0;

  const handOver = () => {
    const overlay = document.querySelector<HTMLElement>('[data-command-palette-overlay]');

    if ((!overlay || overlay.style.opacity === '0') && frames++ < 60) {
      requestAnimationFrame(handOver);

      return;
    }

    hidePalettePull(bar, false);

    // The palette drops in from these, so they go once it has settled.
    void (overlay ? settled(overlay) : Promise.resolve()).then(() => {
      for (const name of ['--palette-from-y', '--palette-from-scale', '--palette-from-opacity'])
        root.removeProperty(name);
    });
  };

  requestAnimationFrame(handOver);
};

// The closing sheets' slide, once React has drawn them exiting, plus a frame for the page to paint
// without them.
const sheetsLeave = async () => {
  await nextFrame();
  await nextFrame();
  await Promise.all([...document.querySelectorAll('[data-side-sheet]')].map(settled));
  await nextFrame();
};

/**
 * Going somewhere new from an open sheet, like a ticket in Tickets, closes the sheet first and
 * waits for it to leave. iOS draws the swipe back to a page from a snapshot taken as you left it,
 * so leaving with the sheet still on screen would bring it back in that preview. Back and forward
 * go straight through, since their pages were snapshotted earlier.
 */
const useCloseSheetsBeforeLeaving = () =>
  useBlocker({
    shouldBlockFn: async ({ action }) => {
      if ((action === 'PUSH' || action === 'REPLACE') && closeOpenSheets()) await sheetsLeave();

      return false;
    },
    enableBeforeUnload: false,
  });

// What a touch turns into once it has moved far enough to tell.
const claimGesture = (gesture: Gesture, dx: number, dy: number) => {
  const kind = classify(dx, dy, gesture.onTopbar);

  // A sideways swipe over code or another sideways scroller scrolls it instead.
  if ((kind === 'left' || kind === 'right') && overSideScroller(gesture.path)) return 'none';

  // Taken by this gesture, so the touch no longer presses what it started on.
  if (kind && kind !== 'none') cancelPress();

  return kind;
};

type Pulls = { panel: HTMLDivElement; bar: HTMLDivElement | null };

const followGesture = (gesture: Gesture, event: TouchEvent, touch: Touch, pulls: Pulls) => {
  const dx = touch.clientX - gesture.x;
  const dy = touch.clientY - gesture.y;

  gesture.kind ??= claimGesture(gesture, dx, dy);

  if (gesture.kind === 'palette') {
    event.preventDefault();
    gesture.pulled = dy;

    if (pulls.bar) showPalettePull(pulls.bar, dy);

    return;
  }

  if (gesture.kind !== 'left' && gesture.kind !== 'right') return;

  // Nothing on that side here, like Run details away from a conversation.
  if (!sheetTitle(gesture.kind)) {
    gesture.kind = 'none';

    return;
  }

  event.preventDefault();
  gesture.pulled = Math.min(
    sheetWidth(window.innerWidth),
    Math.max(0, gesture.kind === 'left' ? dx : -dx),
  );
  showPull(pulls.panel, gesture.kind, gesture.pulled);
};

const releaseVelocity = (ended: Gesture, event: TouchEvent) =>
  ended.pulled / Math.max(1, event.timeStamp - ended.at);

const releasePalette = (ended: Gesture, event: TouchEvent, bar: HTMLDivElement) => {
  if (event.type === 'touchend' && pullOpens(ended.pulled, releaseVelocity(ended, event)))
    openFromPull(bar, ended.pulled);
  else hidePalettePull(bar, true);
};

const releaseSheet = (
  ended: Gesture,
  side: SheetSide,
  event: TouchEvent,
  panel: HTMLDivElement,
) => {
  const width = sheetWidth(window.innerWidth);

  if (
    event.type === 'touchend' &&
    releaseOpens(ended.pulled, width, releaseVelocity(ended, event))
  ) {
    openSheet(side, side === 'left' ? ended.pulled - width : width - ended.pulled);
    // The sheet takes over on its next frame, from where this panel is.
    requestAnimationFrame(() => requestAnimationFrame(() => hidePull(panel, false)));

    return;
  }

  hidePull(panel, true);
};

const usePageGestures = (
  preview: RefObject<HTMLDivElement | null>,
  paletteBar: RefObject<HTMLDivElement | null>,
) =>
  useEffect(() => {
    let gesture: Gesture | undefined;

    // Lets go of a pull whose touch never ended, like one cut off by a second finger or by the
    // touched element going away, which keeps its touchend from reaching the window.
    const letGo = () => {
      const kind = gesture?.kind;

      gesture = undefined;

      if ((kind === 'left' || kind === 'right') && preview.current) hidePull(preview.current, true);

      if (kind === 'palette' && paletteBar.current) hidePalettePull(paletteBar.current, true);
    };

    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      const panel = preview.current;

      if (!gesture || !touch || !panel) return;

      if (event.touches.length > 1) letGo();
      else followGesture(gesture, event, touch, { panel, bar: paletteBar.current });
    };

    const end = (event: TouchEvent) => {
      const ended = gesture;

      gesture = undefined;

      if (ended?.kind === 'palette' && paletteBar.current)
        releasePalette(ended, event, paletteBar.current);
      else if (preview.current && (ended?.kind === 'left' || ended?.kind === 'right'))
        releaseSheet(ended, ended.kind, event, preview.current);
    };

    return listenToTouches(window, {
      start: (event) => {
        letGo();
        gesture = startGesture(event);
      },
      move,
      end,
    });
  }, [preview, paletteBar]);

/**
 * Phone gestures on the page: swipe right for the Tickets sheet and left for Run details, the sheet
 * following the finger, and pull down the top bar for the command palette, which drops in with the
 * finger like Spotlight. The outer edges stay
 * with iOS's own back and forward swipe.
 */
export const SheetSwipe = () => {
  const preview = useRef<HTMLDivElement>(null);

  useCloseSheetsBeforeLeaving();

  const paletteBar = useRef<HTMLDivElement>(null);

  usePageGestures(preview, paletteBar);

  return (
    <>
      <div ref={preview} className="sheet-pull" hidden aria-hidden="true">
        <div className="sheet-pull-panel" data-popup />
      </div>
      <div
        ref={paletteBar}
        className="command-palette-overlay palette-pull"
        hidden
        aria-hidden="true"
        data-command-palette-overlay
      >
        <div className="command-palette palette-pull-bar" data-popup>
          <div className="command-palette-search">
            <Search size={18} />
            <span>Search Visor…</span>
          </div>
        </div>
      </div>
    </>
  );
};

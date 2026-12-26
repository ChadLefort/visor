import { Debouncer } from '@tanstack/pacer/debouncer';
import { useRouter } from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';
import { FILE_BACK, FILE_FORWARD } from '@visor/editor/tab-commands';
import { available, runCommand } from '@visor/ui/commands/registry';
import { isEditable } from '@visor/ui/vim/keys';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { usePaneWindow } from '~/web/panes/window/pane-window';
import { desktopBridge } from '~/web/shared/desktop-bridge';
import { overSideScroller } from '~/web/shared/layout/side-scroller';

import { swipeProgress, swipeStep } from './swipe';
import type { Swipe } from './swipe';
import './assets/swipe.css';

const showSwipe = (element: HTMLDivElement | null, swipe: Swipe | undefined) => {
  if (!element) return;

  const progress = swipeProgress(swipe);

  element.dataset.direction = (swipe?.total ?? 0) < 0 ? 'back' : 'forward';
  element.dataset.armed = String(progress >= 1);
  element.style.setProperty('--swipe-progress', String(progress));
};

const goBack = (history: RouterHistory) => {
  if (!runCommand(FILE_BACK)) history.back();
};

const goForward = (history: RouterHistory) => {
  if (!runCommand(FILE_FORWARD)) history.forward();
};

const nothingBack = () =>
  window.history.length < 2 && !available().some(({ id }) => id === FILE_BACK);

const swipeHistory = (history: RouterHistory, arrow: RefObject<HTMLDivElement | null>) => {
  let swipe: Swipe | undefined;

  const quiet = new Debouncer(
    () => {
      swipe = undefined;
      showSwipe(arrow.current, swipe);
    },
    { wait: 220 },
  );

  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey) return;

    // A swipe back with nowhere to go is left alone, arrow included. The window's history counts
    // pages from before a full load, like switching instances, which the router's own count doesn't.
    const step = swipeStep(
      swipe,
      event.deltaX,
      event.deltaY,
      () =>
        (event.deltaX < 0 && nothingBack()) ||
        overSideScroller(event.composedPath(), event.deltaX < 0 ? 'start' : 'end'),
    );

    swipe = step.swipe;
    showSwipe(arrow.current, swipe);

    if (step.go === 'back') goBack(history);
    else if (step.go === 'forward') goForward(history);

    quiet.maybeExecute();
  };

  return { onWheel, stop: quiet.cancel };
};

const mouseHistory = (history: RouterHistory) => (event: MouseEvent) => {
  if (event.button === 3) goBack(history);

  if (event.button === 4) goForward(history);
};

// The webview still goes back on Backspace outside a text field, which nothing here expects.
const onKeyDown = (event: KeyboardEvent) => {
  if (
    event.key === 'Backspace' &&
    event.isTrusted &&
    !event.defaultPrevented &&
    !isEditable(event.composedPath()[0] ?? null)
  ) {
    event.preventDefault();
  }
};

// Browsers walk history on the mouse's back and forward buttons and on a two-finger trackpad swipe;
// the desktop webview does neither, so the desktop app does both here. It also keeps the webview
// from going back on Backspace, which browsers stopped doing long ago.
export const DesktopHistory = () => {
  const arrow = useRef<HTMLDivElement>(null);
  const active = useRouter();
  // oxlint-disable-next-line visor/comments -- as in a browser, which walks the window's history and not a pane's
  const router = usePaneWindow(({ appRouter }) => appRouter) ?? active;

  useEffect(() => {
    if (!desktopBridge()) return;

    // Through the router's history, so route blockers like unsaved Settings still ask first.
    const { history } = router;
    const swipe = swipeHistory(history, arrow);
    const onMouseUp = mouseHistory(history);

    window.addEventListener('wheel', swipe.onWheel, { passive: true });
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      swipe.stop();
      window.removeEventListener('wheel', swipe.onWheel);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [router]);

  return (
    <div ref={arrow} className="swipe-arrow" aria-hidden="true">
      <ArrowLeft size={22} />
    </div>
  );
};

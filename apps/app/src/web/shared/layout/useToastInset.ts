import { PHONE_QUERY } from '@visor/ui/responsive/breakpoints';
import { toastQueue } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';

const NEAR_FOOT = 48;

const reach = (bars: Iterable<Element>) => {
  const foot = window.visualViewport?.height ?? window.innerHeight;
  let inset = 0;

  for (const bar of bars) {
    const { top, bottom } = bar.getBoundingClientRect();

    if (bar.checkVisibility() && bottom > foot - NEAR_FOOT && top < foot) {
      inset = Math.max(inset, foot - top);
    }
  }

  return Math.ceil(inset);
};

const followBars = (root: HTMLElement) => {
  const observed = new Set<Element>();
  let frame = 0;
  const sizes = new ResizeObserver(() => schedule());
  const changes = new MutationObserver(() => schedule());
  const viewport = window.visualViewport;

  const apply = () => {
    frame = 0;

    const bars = document.querySelectorAll('[data-pinned-bar]');

    for (const bar of observed) {
      if (!bar.isConnected) {
        observed.delete(bar);
        sizes.unobserve(bar);
      }
    }

    for (const bar of bars) {
      if (!observed.has(bar)) {
        observed.add(bar);
        sizes.observe(bar);
      }
    }

    const inset = reach(bars);

    if (inset) root.style.setProperty('--toast-inset-bottom', `${inset}px`);
    else root.style.removeProperty('--toast-inset-bottom');
  };

  const schedule = () => {
    frame ||= requestAnimationFrame(apply);
  };

  apply();
  changes.observe(document.body, { childList: true, subtree: true });
  viewport?.addEventListener('resize', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('scroll', schedule, { capture: true, passive: true });

  return () => {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    changes.disconnect();
    viewport?.removeEventListener('resize', schedule);
    window.removeEventListener('resize', schedule);
    document.removeEventListener('scroll', schedule, { capture: true });
    root.style.removeProperty('--toast-inset-bottom');
  };
};

/**
 * Shares how far the pinned bar at the foot of a phone reaches up, like the composer or a save bar,
 * as `--toast-inset-bottom`, so toasts sit above it rather than over its buttons. It follows the
 * bar as it grows and goes back to nothing when no bar is showing there. A bar in a dialog counts
 * too, since toasts show over dialogs. It measures only while a toast is showing, so a page with
 * none, like a reply streaming in, pays nothing. Wide screens show toasts at the top and skip this.
 */
export const useToastInset = () => {
  useEffect(() => {
    const phone = matchMedia(PHONE_QUERY);
    let stop: (() => void) | undefined;

    const toggle = () => {
      const showing = phone.matches && toastQueue.visibleToasts.length > 0;

      if (showing === Boolean(stop)) return;

      stop?.();
      stop = showing ? followBars(document.documentElement) : undefined;
    };

    toggle();
    phone.addEventListener('change', toggle);

    const unsubscribe = toastQueue.subscribe(toggle);

    return () => {
      phone.removeEventListener('change', toggle);
      unsubscribe();
      stop?.();
    };
  }, []);
};

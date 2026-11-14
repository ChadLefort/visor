import { useLayoutEffect, useRef } from 'react';

// What's visible starts at the top of the screen the keyboard leaves, as iOS pans it, or lower
// where a panel around the composer clips it, like the page under a phone's header.
const visibleTop = (menu: HTMLElement) => {
  let top = window.visualViewport?.offsetTop ?? 0;

  for (let node = menu.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).overflowY !== 'visible')
      top = Math.max(top, node.getBoundingClientRect().top);
  }

  return top;
};

/**
 * Gives a menu that opens upward from the composer the room between the composer and the top of
 * what's visible as `--menu-room`, for its max height, while it's open.
 */
export const useRoomAbove = <Menu extends HTMLElement>(open: boolean) => {
  const ref = useRef<Menu>(null);

  useLayoutEffect(() => {
    const menu = ref.current;
    const viewport = window.visualViewport;

    if (!open || !menu) return;

    const fit = () => {
      const room = menu.getBoundingClientRect().bottom - visibleTop(menu) - 8;

      menu.style.setProperty('--menu-room', `${Math.max(0, Math.floor(room))}px`);
    };

    const composer = new ResizeObserver(fit);

    fit();
    composer.observe(menu.parentElement ?? menu);
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', fit);

    return () => {
      composer.disconnect();
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
      window.removeEventListener('scroll', fit);
    };
  }, [open]);

  return ref;
};

import { type RefObject, useEffect } from 'react';

/**
 * Keeps the Keys panel's pinned filter bar and group headings flush however tall they get, as the
 * bar wraps or the text grows. Sets on the panel, from measured heights: `--keys-pinned-above`, a
 * phone's sticky page title, which the bar pins under; `--keys-pinned-bar`, the bar while it pins
 * in the same scrolling view as the rows; and `--keys-pinned-heading`.
 */
export const usePinnedKeys = (list: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const panel = list.current?.closest<HTMLElement>('.settings-panel');
    const bar = panel?.querySelector<HTMLElement>(':scope > .settings-panel-toolbar');

    if (!panel || !bar) return;

    const title = panel
      .closest('[data-section]')
      ?.querySelector<HTMLElement>('.settings-page-header');

    const height = (element: Element | null | undefined) =>
      element ? element.getBoundingClientRect().height : 0;

    const sticky = (element: Element | null | undefined) =>
      element ? getComputedStyle(element).position === 'sticky' : false;

    const measure = () => {
      panel.style.setProperty('--keys-pinned-above', `${sticky(title) ? height(title) : 0}px`);
      panel.style.setProperty('--keys-pinned-bar', `${sticky(bar) ? height(bar) : 0}px`);
      panel.style.setProperty('--keys-pinned-heading', `${height(panel.querySelector('h3'))}px`);
    };

    const observer = new ResizeObserver(measure);

    for (const element of [panel, bar, title, panel.querySelector('h3')])
      if (element) observer.observe(element);

    return () => observer.disconnect();
  }, [list]);
};

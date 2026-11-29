import { useEffect } from 'react';
import type { RefObject } from 'react';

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

    for (const element of [panel, bar, title, panel.querySelector('h3')]) {
      if (element) observer.observe(element);
    }

    return () => observer.disconnect();
  }, [list]);
};

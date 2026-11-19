import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';

import './assets/panels.css';

type PageTabsProps = {
  label: string;
  /** The tab showing, whose link carries `aria-current="page"`. */
  current: string;
  children: ReactNode;
};

/**
 * Puts the strip's highlight under the current tab, sliding it there from the last one, and keeps
 * it there as the tabs change size, like when their counts come in.
 */
const useHighlight = (strip: React.RefObject<HTMLElement | null>, current: string) => {
  const highlight = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const nav = strip.current;
    const mark = highlight.current;

    if (!nav || !mark) return;

    const place = () => {
      const tab = nav.querySelector<HTMLElement>('[aria-current="page"]');

      mark.hidden = !tab;

      if (!tab) return;

      mark.style.left = `${tab.offsetLeft}px`;
      mark.style.width = `${tab.offsetWidth}px`;
    };

    place();

    const observer = new ResizeObserver(place);

    for (const tab of nav.children) observer.observe(tab);

    // The first place is where it starts; only moves after it slide.
    requestAnimationFrame(() => mark.setAttribute('data-ready', ''));

    return () => observer.disconnect();
  }, [strip, current]);

  return highlight;
};

/**
 * A page's tabs, as links. A phone scrolls the strip sideways, so the current tab is brought into
 * it when the page opens and whenever it changes, without moving the page itself.
 */
export const PageTabs: FC<PageTabsProps> = ({ label, current, children }) => {
  const strip = useRef<HTMLElement>(null);
  const highlight = useHighlight(strip, current);

  useEffect(() => {
    const nav = strip.current;
    const tab = nav?.querySelector('[aria-current="page"]');

    if (!nav || !tab) return;

    const bounds = nav.getBoundingClientRect();
    const box = tab.getBoundingClientRect();

    if (box.left < bounds.left) nav.scrollLeft -= bounds.left - box.left;
    else if (box.right > bounds.right) nav.scrollLeft += box.right - bounds.right;
  }, [current]);

  return (
    <nav ref={strip} className="segmented page-tabs" aria-label={label} {...{ [VIM.tabs]: true }}>
      <span ref={highlight} className="page-tabs-highlight" aria-hidden="true" />
      {children}
    </nav>
  );
};

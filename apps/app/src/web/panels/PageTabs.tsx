import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useEffect, useRef } from 'react';

import './assets/panels.css';

type PageTabsProps = {
  label: string;
  /** The tab showing, whose link carries `aria-current="page"`. */
  current: string;
  children: ReactNode;
};

/**
 * A page's tabs, as links. A phone scrolls the strip sideways, so the current tab is brought into
 * it when the page opens and whenever it changes, without moving the page itself.
 */
export const PageTabs: FC<PageTabsProps> = ({ label, current, children }) => {
  const strip = useRef<HTMLElement>(null);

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
      {children}
    </nav>
  );
};

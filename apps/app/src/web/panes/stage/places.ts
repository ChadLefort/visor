import { flushSync } from 'react-dom';

import { pageTop, scrollPage } from '../window/usePaneScroll';
import { paneMain } from './split-state';

const firstBelow = (within: Element, edge: number): Element | undefined => {
  for (const child of within.children) {
    const { top, bottom, height } = child.getBoundingClientRect();

    if (height > 0 && bottom <= edge) continue;

    const { position, display } = getComputedStyle(child);

    if (position === 'sticky' || position === 'fixed' || display === 'inline') continue;

    // oxlint-disable-next-line visor/comments -- display: contents has no height and still draws what it holds
    const found = height === 0 || top < edge ? firstBelow(child, edge) : child;

    if (found || height > 0) return found ?? child;
  }

  return undefined;
};

const hold = (box: HTMLElement, page: boolean) => {
  const read = () => (page ? pageTop(box) : box.scrollTop);
  // oxlint-disable-next-line visor/comments -- main starts under the top bar, whether it scrolls or the window does
  const edge = () => box.getBoundingClientRect().top + (page ? window.scrollY : 0);

  const write = (top: number) => {
    if (page) scrollPage(box, top);
    else box.scrollTop = top;
  };

  const kept = read();
  const atEnd = !page && box.scrollHeight - box.clientHeight - kept < 1;
  const first = firstBelow(box, edge());
  const was = first?.getBoundingClientRect();
  const below = (was?.top ?? 0) - edge();

  return () => {
    write(atEnd ? box.scrollHeight : kept);

    if (atEnd || !first || !was) return;

    const now = first.getBoundingClientRect();
    // oxlint-disable-next-line visor/comments -- text cut off at the top wraps anew, so the same share of it stays cut off
    const wanted = below < 0 ? (below / was.height) * now.height : below;

    write(read() + now.top - edge() - wanted);
  };
};

export const holdPlaces = (id: string, change: () => void) => {
  const main = paneMain(id);

  const inner = [...(main?.querySelectorAll<HTMLElement>('*') ?? [])];

  const restore = [
    ...(main && pageTop(main) > 0 ? [hold(main, true)] : []),
    ...inner.filter(({ scrollTop }) => scrollTop > 0).map((box) => hold(box, false)),
  ];

  flushSync(change);

  for (const put of restore) put();
};

import { glide } from '@visor/ui/controls/disclosure-motion';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';

import { DRAG_THRESHOLD } from '../drag/pane-drag';
import { moveTab } from './tab-actions';

const tabsIn = (strip: HTMLElement) => [...strip.querySelectorAll<HTMLElement>('[data-pane-tab]')];

export const tabUnder = (target: EventTarget) =>
  target instanceof Element
    ? target.closest<HTMLElement>('[data-pane-tab]')?.dataset.paneTab
    : undefined;

const slide = (strip: HTMLElement, change: () => void) => {
  const before = tabsIn(strip).map((tab) => ({ tab, box: tab.getBoundingClientRect() }));

  for (const { tab } of before) {
    for (const animation of tab.getAnimations()) animation.cancel();
  }

  flushSync(change);

  for (const { tab, box } of before) glide(tab, box);
};

export const carryTab = (down: ReactPointerEvent<HTMLElement>) => {
  const id = tabUnder(down.target);

  // oxlint-disable-next-line visor/comments -- a finger scrolls the strip, and the browser takes the pointer away for it
  if (down.button !== 0 || down.pointerType === 'touch' || !id) return;

  const strip = down.currentTarget;
  const { pointerId, clientX } = down;
  const listening = new AbortController();
  const { signal } = listening;
  let carrying = false;

  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;

    carrying ||= Math.abs(event.clientX - clientX) >= DRAG_THRESHOLD;

    if (!carrying) return;

    strip.dataset.carrying = '';

    const tabs = tabsIn(strip);
    const at = tabs.findIndex((tab) => tab.dataset.paneTab === id);
    // oxlint-disable-next-line visor/comments -- offsets leave out the slide a tab is still in, which rects have
    const x = event.clientX - strip.getBoundingClientRect().left + strip.scrollLeft;
    const middle = (tab: HTMLElement) => tab.offsetLeft + tab.offsetWidth / 2;
    const [before, after] = [tabs[at - 1], tabs[at + 1]];

    if (before && x < middle(before)) slide(strip, () => moveTab(id, -1));
    else if (after && x > middle(after)) slide(strip, () => moveTab(id, 1));
  };

  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;

    listening.abort();
    delete strip.dataset.carrying;
  };

  window.addEventListener('pointermove', move, { signal });
  window.addEventListener('pointerup', end, { signal });
  window.addEventListener('pointercancel', end, { signal });
};

import { findDrop } from '@visor/shared/panes/pane-drop';
import type { PaneDrop } from '@visor/shared/panes/pane-drop';
import type { PaneFrame } from '@visor/shared/panes/pane-frames';
import { PANE_GAP } from '@visor/shared/panes/pane-gap';
import { paneLayout } from '@visor/shared/panes/pane-layout';
import type { IconComponent } from '@visor/ui/marks/BrandIcons';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createStore } from 'zustand';

import { place } from '../stage/actions';
import { measureRoom, movedLayout } from '../stage/split-state';
import { movePane, showTab } from '../tabs/tab-actions';
import { paneWindow, tiled } from '../window/pane-window';

export type Aim = { drop: PaneDrop; lit: PaneFrame };

type Look = { title: string; icon: IconComponent };

type PaneDrag = { aim?: Aim; tab?: string; carried?: Look & { x: number; y: number } };

export const paneDrag = createStore<PaneDrag>()(() => ({}));

export const DRAG_THRESHOLD = 6;

// oxlint-disable-next-line visor/comments -- as long as the Mac app waits, so a pane passing over a tab doesn't open it
const TAB_HOVER_MS = 600;

const surfaceOf = (area: HTMLElement) => {
  const { split, home } = paneWindow.getState();

  if (split && tiled(split)) {
    const { left, top } = area.getBoundingClientRect();

    return { layout: split.layout, room: split.room, left, top };
  }

  const room = measureRoom(area);
  const left = (area.parentElement?.getBoundingClientRect().left ?? 0) + PANE_GAP;

  return { layout: paneLayout(home), room, left, top: window.innerHeight - room.height - PANE_GAP };
};

export const aimAt = (
  area: HTMLElement,
  { x, y }: { x: number; y: number },
  moved?: string,
): Aim | undefined => {
  const { layout, room, left, top } = surfaceOf(area);
  const drop = findDrop({ x: x - left, y: y - top }, layout, room);

  if (!drop || (moved && !movedLayout(layout, moved, drop.target, room))) return undefined;

  return { drop, lit: { ...drop.lit, x: drop.lit.x + left, y: drop.lit.y + top } };
};

const tabAt = ({ x, y }: { x: number; y: number }) =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-pane-tab]')?.dataset.paneTab;

export const carryPane = (down: ReactPointerEvent<HTMLElement>, pane: string, look: Look) => {
  if (down.button !== 0) return;

  const header = down.currentTarget;
  const { pointerId, clientX, clientY } = down;
  const listening = new AbortController();
  const { signal } = listening;
  let carrying = false;
  let opening: ReturnType<typeof setTimeout> | undefined;

  const over = (tab: string | undefined) => {
    if (tab === paneDrag.getState().tab) return;

    clearTimeout(opening);
    paneDrag.setState({ tab });

    if (tab) opening = setTimeout(() => showTab(tab), TAB_HOVER_MS);
  };

  const end = () => {
    listening.abort();
    over(undefined);
    paneDrag.setState({ carried: undefined, aim: undefined });
  };

  // oxlint-disable-next-line visor/comments -- the app's own cancel means a held header's menu, or once it is carried, the finger lifting
  const cancel = ({ isTrusted }: PointerEvent) => {
    if (isTrusted || !carrying) end();
  };

  const move = (event: PointerEvent) => {
    const { area } = paneWindow.getState();

    if (event.pointerId !== pointerId || !area) return;

    if (!carrying) {
      if (Math.hypot(event.clientX - clientX, event.clientY - clientY) < DRAG_THRESHOLD) return;

      carrying = true;
      header.setPointerCapture(pointerId);
    }

    const at = { x: event.clientX, y: event.clientY };

    over(tabAt(at));
    paneDrag.setState({ carried: { ...look, ...at }, aim: aimAt(area, at, pane) });
  };

  const release = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;

    const { aim, tab } = paneDrag.getState();

    end();

    if (tab) movePane(pane, tab);
    else if (aim) void place({ pane }, aim.drop);
  };

  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !carrying) return;

    event.preventDefault();
    event.stopPropagation();
    end();
  };

  window.addEventListener('pointermove', move, { signal });
  window.addEventListener('pointerup', release, { signal });
  window.addEventListener('pointercancel', cancel, { signal });
  window.addEventListener('keydown', escape, { capture: true, signal });
};

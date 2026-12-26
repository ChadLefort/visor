import {
  DIVIDER_STEP,
  dividerMiddle,
  dividerPosition,
  dividerShare,
  paneFrames,
} from '@visor/shared/panes/pane-frames';
import type { PaneDivider, PaneFrame } from '@visor/shared/panes/pane-frames';
import { resizePanes } from '@visor/shared/panes/pane-layout';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import { settle } from '@visor/shared/panes/pane-snap';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';

import { even, resize } from '../stage/actions';
import { paneElement } from '../stage/split-state';
import { paneWindow, usePaneWindow, useTiled } from '../window/pane-window';
import './assets/pane-dividers.css';

const GRIP = 2;

const keyOf = ({ path, index }: PaneDivider) => `${path.join('.')}:${index}`;

const boxOf = ({ x, y, width, height }: PaneFrame) => ({
  left: `${x}px`,
  top: `${y}px`,
  width: `${width}px`,
  height: `${height}px`,
});

const gripOf = ({ axis, frame: { x, y, width, height } }: PaneDivider) =>
  boxOf(
    axis === 'row'
      ? { x: x - GRIP, y, width: width + 2 * GRIP, height }
      : { x, y: y - GRIP, width, height: height + 2 * GRIP },
  );

// oxlint-disable-next-line visor/comments -- a React render per frame would redraw every page
const paint = (area: HTMLElement, layout: PaneLayout, room: PaneFrame) => {
  const frames = paneFrames(layout.root, room);

  for (const [id, frame] of Object.entries(frames.panes)) {
    const pane = paneElement(id);

    if (pane) Object.assign(pane.style, boxOf(frame));
  }

  for (const divider of frames.dividers) {
    const grip = area.querySelector<HTMLElement>(`:scope > [data-divider="${keyOf(divider)}"]`);

    if (grip) Object.assign(grip.style, gripOf(divider));
  }
};

const drag = (
  down: ReactPointerEvent<HTMLElement>,
  divider: PaneDivider,
  area: HTMLElement | null,
) => {
  const { split } = paneWindow.getState();

  if (down.button !== 0 || !split || !area) return;

  // oxlint-disable-next-line visor/comments -- or the press takes focus from the composer
  down.preventDefault();

  const handle = down.currentTarget;
  const { pointerId } = down;
  const { tab, layout, room } = split;
  const { dividers } = paneFrames(layout.root, room);

  const along = (event: { clientX: number; clientY: number }) =>
    divider.axis === 'row' ? event.clientX : event.clientY;

  const start = along(down);
  const listening = new AbortController();
  const { signal } = listening;
  let pointer: PointerEvent | undefined;
  let next: PaneLayout | undefined;
  let frame = 0;

  const replaced = () => {
    const now = paneWindow.getState().split;

    return now?.tab !== tab || now.layout !== layout;
  };

  const draw = () => {
    frame = 0;

    if (!pointer) return;

    if (replaced()) {
      restore();

      return;
    }

    const wanted = dividerMiddle(divider) + along(pointer) - start;

    const position =
      pointer.metaKey || pointer.ctrlKey ? wanted : settle(wanted, divider, dividers).position;

    next = resizePanes(layout, divider, dividerShare(divider, position));
    paint(area, next, room);
  };

  const stop = () => {
    listening.abort();
    cancelAnimationFrame(frame);
    delete handle.dataset.dragging;
  };

  const restore = () => {
    stop();

    const now = paneWindow.getState().split;

    if (now) paint(area, now.layout, now.room);
  };

  // oxlint-disable-next-line visor/comments -- a finger that moved gets a cancel of the app's own as it lifts, to end React Aria's press
  const cancel = ({ isTrusted }: PointerEvent) => {
    if (isTrusted) restore();
  };

  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;

    pointer = event;
    frame ||= requestAnimationFrame(draw);
  };

  const release = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;

    if (frame) {
      cancelAnimationFrame(frame);
      draw();
    }

    stop();

    if (next && !replaced()) resize(next);
  };

  const escape = (event: globalThis.KeyboardEvent) => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    event.stopPropagation();
    restore();
  };

  handle.setPointerCapture(pointerId);
  handle.dataset.dragging = '';
  // oxlint-disable-next-line visor/comments -- a divider removed mid-drag hears nothing more
  window.addEventListener('pointermove', move, { signal });
  window.addEventListener('pointerup', release, { signal });
  window.addEventListener('pointercancel', cancel, { signal });
  window.addEventListener('lostpointercapture', restore, { signal });
  window.addEventListener('keydown', escape, { capture: true, signal });
};

const keyShare = (key: string, { axis }: PaneDivider, share: number) => {
  const [back, on] = axis === 'row' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];

  if (key === back) return share - DIVIDER_STEP;

  if (key === on) return share + DIVIDER_STEP;

  if (key === 'Home') return 0;

  return key === 'End' ? 1 : undefined;
};

type DividerProps = {
  divider: PaneDivider;
  layout: PaneLayout;
  area: RefObject<HTMLElement | null>;
};

const Divider = ({ divider, layout, area }: DividerProps) => {
  const share = dividerShare(divider, dividerMiddle(divider));
  const reach = (wanted: number) => dividerShare(divider, dividerPosition(divider, wanted));
  const percent = (value: number) => Math.round(value * 100);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const wanted = keyShare(event.key, divider, share);

    if (wanted === undefined || event.altKey || event.ctrlKey || event.metaKey) return;

    event.preventDefault();
    event.stopPropagation();
    resize(resizePanes(layout, divider, reach(wanted)));
  };

  return (
    <div
      className="pane-divider"
      data-divider={keyOf(divider)}
      role="separator"
      aria-label="Resize panes"
      aria-orientation={divider.axis === 'row' ? 'vertical' : 'horizontal'}
      aria-valuemin={percent(reach(0))}
      aria-valuemax={percent(reach(1))}
      aria-valuenow={percent(share)}
      tabIndex={0}
      style={gripOf(divider)}
      onPointerDown={(event) => drag(event, divider, area.current)}
      onKeyDown={onKeyDown}
      onDoubleClick={(event) => {
        if (event.altKey) even();
        else resize(resizePanes(layout, divider, reach(0.5)));
      }}
    />
  );
};

export const PaneDividers = ({ area }: { area: RefObject<HTMLElement | null> }) => {
  const layout = usePaneWindow(({ split }) => split?.layout);
  const room = usePaneWindow(({ split }) => split?.room);
  const shown = useTiled();

  if (!shown || !layout || !room || layout.maximized) return null;

  return paneFrames(layout.root, room).dividers.map((divider) => (
    <Divider key={keyOf(divider)} divider={divider} layout={layout} area={area} />
  ));
};

import { clampSidebarWidth, SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import type { SidebarSide } from '@visor/shared/appearance/sidebar-widths';
import { CONVERSATION_ROOM, MAIN_ROOM } from '@visor/shared/layout/desktop-layout';
import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

import { commitSidebarWidth, setSidebarWidth } from '~/web/preferences/sidebar-widths';

import { useDividerDrag, useDividerKeys } from './divider';
import '../assets/sidebar-resize.css';

const useSidebarSize = (side: SidebarSide) => {
  const handle = useRef<HTMLDivElement>(null);
  const limits = SIDEBAR_LIMITS[side];
  const [size, setSize] = useState({ width: limits.default, max: limits.max });

  useEffect(() => {
    const pane =
      handle.current?.closest<HTMLElement>('[data-side-sheet]') ?? handle.current?.parentElement;

    const parent = pane?.parentElement;

    if (!pane || !parent) return;

    const measure = () => {
      const width = Math.round(pane.getBoundingClientRect().width);
      const reserved = side === 'navigation' ? MAIN_ROOM : CONVERSATION_ROOM;
      const max = Math.max(limits.min, Math.min(limits.max, parent.clientWidth - reserved));

      if (width > 0) {
        setSize((previous) =>
          previous.width === width && previous.max === max ? previous : { width, max },
        );
      }
    };

    // The observer's first call measures once the page has laid out. Measuring here as well would
    // make the browser lay out the whole page inside this effect.
    const observer = new ResizeObserver(measure);

    observer.observe(parent);
    observer.observe(pane);

    return () => observer.disconnect();
  }, [side, limits]);

  return { handle, limits, size };
};

type SidebarResizeProps = { side: SidebarSide };

export const SidebarResize: FC<SidebarResizeProps> = ({ side }) => {
  const { handle, limits, size } = useSidebarSize(side);

  const resize = (width: number, commit = true) =>
    setSidebarWidth(side, clampSidebarWidth(side, width, size.max), commit);

  const direction = side === 'navigation' ? 1 : -1;

  const { dragging, events } = useDividerDrag({
    direction,
    width: () => size.width,
    resize: (width) => resize(width, false),
    onDragChange: (started) => {
      if (!started) commitSidebarWidth(side);
    },
  });

  const keys = useDividerKeys({
    direction,
    width: () => size.width,
    min: limits.min,
    max: size.max,
    resize,
  });

  return (
    <div
      ref={handle}
      className="sidebar-resize"
      data-side={side}
      data-dragging={dragging || undefined}
      role="separator"
      aria-label={side === 'navigation' ? 'Resize navigation sidebar' : 'Resize details sidebar'}
      aria-orientation="vertical"
      aria-valuemin={limits.min}
      aria-valuemax={size.max}
      aria-valuenow={size.width}
      aria-valuetext={`${size.width} pixels`}
      tabIndex={0}
      {...events}
      {...keys}
      onDoubleClick={() => resize(limits.default)}
    />
  );
};

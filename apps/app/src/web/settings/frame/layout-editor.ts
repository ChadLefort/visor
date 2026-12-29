import { frameFormats } from '@visor/frame-shared/devices/format';
import { FRAME_GRID } from '@visor/frame-shared/wire/frame';
import type { FrameCard } from '@visor/frame-shared/wire/frame';
import type { CSSProperties } from 'react';

export const cardPlace = ({
  x,
  y,
  w,
  h,
}: Pick<FrameCard, 'x' | 'y' | 'w' | 'h'>): CSSProperties => ({
  left: `${(x / FRAME_GRID.columns) * 100}%`,
  top: `${(y / FRAME_GRID.rows) * 100}%`,
  width: `${(w / FRAME_GRID.columns) * 100}%`,
  height: `${(h / FRAME_GRID.rows) * 100}%`,
});

export const shortDay = (at: string) => frameFormats().monthDay.format(new Date(at));

export const rowTime = (at: string) => frameFormats().clock.format(new Date(at));

export const CARD_DRAG = 'application/x-visor-frame-card';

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

const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export const clockFace = (at: number) => CLOCK.format(at).replace(/ [AP]M$/, '');

const LONG_DAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

export const longDay = (at: number) => LONG_DAY.format(at);

export const shortDay = (at: string) => SHORT_DAY.format(new Date(at));

export const rowTime = (at: string) => CLOCK.format(new Date(at));

export const CARD_DRAG = 'application/x-visor-frame-card';

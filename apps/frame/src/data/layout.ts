import { DEFAULT_FRAME_LAYOUT, FRAME_GRID } from '@visor/shared/frame/frame';
import type { FrameCard, FrameEntity, FrameHome, FrameLayout } from '@visor/shared/frame/frame';
import type { FrameCameras } from '@visor/shared/frame/frame-camera';
import type { CSSProperties } from 'react';

import { useFrame } from './store';

export const useLayout = (): FrameLayout => useFrame('layout') ?? DEFAULT_FRAME_LAYOUT;

export const fitted = (card: FrameCard, header: boolean) => {
  const top = header ? 1 : 0;
  const x = Math.min(Math.max(card.x, 0), FRAME_GRID.columns - 1);
  const y = Math.min(Math.max(card.y, top), FRAME_GRID.rows - 1);

  return {
    x,
    y,
    w: Math.min(Math.max(card.w, 1), FRAME_GRID.columns - x),
    h: Math.min(Math.max(card.h, 1), FRAME_GRID.rows - y),
  };
};

export const gridArea = ({ x, y, w, h }: ReturnType<typeof fitted>): CSSProperties => ({
  gridColumn: `${x + 1} / span ${w}`,
  gridRow: `${y + 1} / span ${h}`,
});

export const cardArea = (
  card: FrameCard,
  entities: readonly FrameEntity[],
  cameras: FrameCameras | undefined,
) => {
  if (card.kind === 'entity') return entities.find(({ id }) => id === card.entity)?.area;

  return card.kind === 'camera' ? cameras?.find(({ id }) => id === card.entity)?.area : undefined;
};

export const cardAreas = (
  cards: readonly FrameCard[],
  entities: readonly FrameEntity[],
  cameras: FrameCameras | undefined,
  areas: FrameHome['areas'],
) => {
  const shown = new Set(cards.flatMap((card) => cardArea(card, entities, cameras) ?? []));

  return areas.filter(({ id }) => shown.has(id));
};

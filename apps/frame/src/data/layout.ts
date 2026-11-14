import {
  DEFAULT_FRAME_LAYOUT,
  FRAME_GRID,
  type FrameCard,
  type FrameEntity,
  type FrameHome,
  type FrameLayout,
} from '@visor/shared/frame';
import type { FrameCameras } from '@visor/shared/frame-camera';
import type { CSSProperties } from 'react';

import { useFrame } from './store';

/** The owner's layout from Settings, Frame, or the default until the stream sends one. */
export const useLayout = (): FrameLayout => useFrame('layout') ?? DEFAULT_FRAME_LAYOUT;

/** A card kept inside the 16 by 10 grid, and on a tab below the header row. */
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

/** Where a fitted card sits in the grid's CSS. */
export const gridArea = ({ x, y, w, h }: ReturnType<typeof fitted>): CSSProperties => ({
  gridColumn: `${x + 1} / span ${w}`,
  gridRow: `${y + 1} / span ${h}`,
});

/**
 * A card's room: an entity card's entity's area, a camera card's camera's from the `cameras`
 * section; nothing for the rest, such as weather, lists and the clock.
 */
export const cardArea = (
  card: FrameCard,
  entities: readonly FrameEntity[],
  cameras: FrameCameras | undefined,
) => {
  if (card.kind === 'entity') return entities.find(({ id }) => id === card.entity)?.area;

  return card.kind === 'camera' ? cameras?.find(({ id }) => id === card.entity)?.area : undefined;
};

/** The areas of a screen's entity and camera cards, in Home Assistant's order, for its chips. */
export const cardAreas = (
  cards: readonly FrameCard[],
  entities: readonly FrameEntity[],
  cameras: FrameCameras | undefined,
  areas: FrameHome['areas'],
) => {
  const shown = new Set(cards.flatMap((card) => cardArea(card, entities, cameras) ?? []));

  return areas.filter(({ id }) => shown.has(id));
};

import type { FrameCameras } from '@visor/frame-shared/wire/camera';
import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';
import type {
  FrameCard,
  FrameEntity,
  FrameHome,
  FrameLayout,
} from '@visor/frame-shared/wire/frame';
import type { GridBox } from '@visor/shared/grid/grid';
import type { CSSProperties } from 'react';

import { useFrame } from './store';

export const useLayout = (): FrameLayout => useFrame('layout') ?? DEFAULT_FRAME_LAYOUT;

export const gridArea = ({ x, y, w, h }: GridBox): CSSProperties => ({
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

import { halfDegrees } from '@visor/frame-shared/devices/entity-text';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';

export const climateReading = (entity: FrameEntity) =>
  [
    entity.current === undefined ? undefined : `${halfDegrees(entity.current)} now`,
    entity.humidity === undefined ? undefined : `${Math.round(entity.humidity)}% humidity`,
  ]
    .filter(Boolean)
    .join(', ');

const LETTER_PX = 9;
const SEGMENT_PADDING_PX = 36;

const segmentWidth = (label: string) => label.length * LETTER_PX + SEGMENT_PADDING_PX;

export const choiceLayout = (labels: readonly string[], width: number) => {
  const needed = labels.reduce((sum, label) => sum + segmentWidth(label), 0);
  const share = width / labels.length;

  if (
    needed <= width &&
    labels.every((label) => !label.includes(' ') || segmentWidth(label) <= share)
  ) {
    return { kind: 'segments' as const };
  }

  return { kind: 'chips' as const, columns: labels.every((label) => label.length <= 10) ? 3 : 2 };
};

import { cardBox, serverParts } from '@visor/frame-shared/layout/cards';
import type { CardSize } from '@visor/frame-shared/layout/cards';

const scaled = (px: number) => `calc(${px}px * var(--scale))`;

export const serverLook = (size: CardSize) => {
  const { width, height } = cardBox(size);
  const short = height <= 230;
  const narrow = width <= 300;

  return {
    ...serverParts(size),
    up: !narrow,
    padding: short ? `${scaled(12)} ${scaled(16)}` : `${scaled(20)} ${scaled(narrow ? 16 : 24)}`,
    gap: scaled(short ? 4 : 8),
    top: scaled(short ? 8 : 16),
    name: `max(16px, ${scaled(short ? 18 : 24)})`,
    value: `max(16px, ${scaled(short ? 18 : 22)})`,
    columns: narrow
      ? `${scaled(64)} minmax(0, 1fr) ${scaled(48)}`
      : `${scaled(84)} minmax(0, 1fr) ${scaled(64)}`,
    columnGap: scaled(narrow ? 8 : 12),
  };
};

export type ServerLook = ReturnType<typeof serverLook>;

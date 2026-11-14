import { cardBox, type CardSize, serverParts } from '@visor/shared/frame-cards';

/** A length at the owner's scale, for a look worked out here rather than in a stylesheet. */
const scaled = (px: number) => `calc(${px}px * var(--scale))`;

/**
 * What a server card has room for, `serverParts`, and how it's spaced, in px at scale 1. A short
 * card, 230 px or less, tightens its padding and type; a narrow one, 300 px or less, its meters'
 * columns, and its uptime steps aside.
 */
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
    /** Font sizes, never under the frame's 16 px. */
    name: `max(16px, ${scaled(short ? 18 : 24)})`,
    value: `max(16px, ${scaled(short ? 18 : 22)})`,
    columns: narrow
      ? `${scaled(64)} minmax(0, 1fr) ${scaled(48)}`
      : `${scaled(84)} minmax(0, 1fr) ${scaled(64)}`,
    columnGap: scaled(narrow ? 8 : 12),
  };
};

export type ServerLook = ReturnType<typeof serverLook>;

import type { CSSProperties } from 'react';

import { QUIET_ZONE } from './qr';
import type { QrCode } from './qr';

// The code's side at the owner's scale, quiet zone included: 360 px at scale 1, less when the
// screen's 800 px can't hold it with the rest of the card.
const SIDE = 'min(calc(360px * var(--scale)), calc(800px - 330px * var(--scale)))';

// Dark on white whatever the theme: a code inverted or tinted for a dark theme reads badly.
const IMAGE: CSSProperties = {
  display: 'block',
  width: SIDE,
  height: SIDE,
  flex: 'none',
  background: '#ffffff',
  shapeRendering: 'crispEdges',
};

const pathOf = ({ size, dark }: QrCode) => {
  let path = '';

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size;) {
      if (!dark[y * size + x]) {
        x++;
        continue;
      }

      const start = x;

      while (x < size && dark[y * size + x]) x++;

      path += `M${start + QUIET_ZONE} ${y + QUIET_ZONE}h${x - start}v1h${start - x}z`;
    }
  }

  return path;
};

export const QrImage = ({ code }: { code: QrCode }) => {
  const span = code.size + QUIET_ZONE * 2;

  return (
    <svg
      role="img"
      aria-label="QR code of the address"
      viewBox={`0 0 ${span} ${span}`}
      style={IMAGE}
      data-modules={code.size}
    >
      <path d={pathOf(code)} fill="#000000" />
    </svg>
  );
};

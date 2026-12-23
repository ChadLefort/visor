import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { rgbaPng } from '../image.node';
import { sentinelInks } from './inks';
import { STILL_EYE_CELLS, stillEyeAt } from './still-eye';

type StillEye = {
  width: number;
  height: number;
  dot: number;
  cells?: number;
  radius?: number;
  background?: string;
};

export const stillEyePng = ({
  width,
  height,
  dot,
  cells = STILL_EYE_CELLS,
  radius,
  background,
}: StillEye) => {
  const inks = sentinelInks({
    page: channels(ONE_DARK.bg),
    text: channels(ONE_DARK.text),
    dim: channels(ONE_DARK.dim),
    accent: channels(ONE_DARK.accent),
  });

  const at = stillEyeAt(cells, radius);
  const left = Math.round((width - cells * dot) / 2);
  const top = Math.round((height - cells * dot) / 2);
  const stride = width * 4 + 1;
  const rows = Buffer.alloc(stride * height);

  if (background) {
    const empty = Buffer.alloc(stride);

    for (let x = 0; x < width; x++) empty.set([...channels(background), 255], 1 + x * 4);

    for (let y = 0; y < height; y++) empty.copy(rows, y * stride);
  }

  for (let y = 0; y < cells * dot; y++) {
    for (let x = 0; x < cells * dot; x++) {
      const cell = at(Math.floor(x / dot), Math.floor(y / dot));

      if (cell) rows.set([...inks[cell.ink], 255], (top + y) * stride + 1 + (left + x) * 4);
    }
  }

  return rgbaPng(width, height, rows);
};

import { clamp, gridAt } from '@visor/brand/dither/grid';

import { DOT } from '../dither/keep-painted';

const EDGE = 0.22;

const UNCOVERED = 0.7;

export const uncoverer = (
  canvas: HTMLCanvasElement,
  picture: HTMLImageElement | HTMLVideoElement,
) => {
  const { width, height } = picture.getBoundingClientRect();
  const columns = Math.max(1, Math.ceil(width / DOT));
  const rows = Math.max(1, Math.ceil(height / DOT));
  const scale = Math.min(2, Math.ceil(devicePixelRatio));
  const mask = document.createElement('canvas');
  const maskContext = mask.getContext('2d');
  const context = canvas.getContext('2d');

  mask.width = columns;
  mask.height = rows;
  canvas.width = columns * DOT * scale;
  canvas.height = rows * DOT * scale;
  canvas.style.width = `${columns * DOT}px`;
  canvas.style.height = `${rows * DOT}px`;

  return (share: number) => {
    if (!context || !maskContext) return;

    const shown = maskContext.createImageData(columns, rows);

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const along = ((x / columns) * 0.62 + (y / rows) * 0.38) * (1 - EDGE);

        if (along + gridAt(x, y) * EDGE <= share) shown.data[(y * columns + x) * 4 + 3] = 255;
      }
    }

    maskContext.putImageData(shown, 0, 0);
    context.globalCompositeOperation = 'copy';
    context.imageSmoothingEnabled = false;
    context.drawImage(mask, 0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'source-in';
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, 0, 0, width * scale, height * scale);
  };
};

export const shareAt = (elapsed: number) => clamp(elapsed / UNCOVERED);

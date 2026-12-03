import {
  EXTENSION_PICK_LIMITS,
  ExtensionPickSchema,
  MAX_EXTENSION_IMAGE,
} from '@visor/shared/browser/browser-extension';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';

import { decodeScreenshot, encodeScreenshot, validateImagePixels } from './image';

type Size = BrowserPick['size'];

type Box = NonNullable<BrowserPick['box']>;

const cropBounds = (pixels: Size, viewport: Size, box: Box) => {
  validateImagePixels(pixels);

  if (
    !ExtensionPickSchema.shape.size.safeParse(viewport).success ||
    ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
    box.width <= 0 ||
    box.height <= 0 ||
    box.width > EXTENSION_PICK_LIMITS.dimension ||
    box.height > EXTENSION_PICK_LIMITS.dimension
  ) {
    throw new Error(
      'The selected element has invalid or oversized bounds. Pick a smaller element.',
    );
  }

  const scaleX = pixels.width / viewport.width;
  const scaleY = pixels.height / viewport.height;
  const left = Math.max(0, box.x) * scaleX;
  const top = Math.max(0, box.y) * scaleY;
  const right = Math.min(viewport.width, box.x + box.width) * scaleX;
  const bottom = Math.min(viewport.height, box.y + box.height) * scaleY;

  if (right <= left || bottom <= top) {
    throw new Error('The selected element is outside the visible page. Pick it again.');
  }

  const x = Math.max(0, Math.floor(left));
  const y = Math.max(0, Math.floor(top));
  const width = Math.min(pixels.width, Math.ceil(right)) - x;
  const height = Math.min(pixels.height, Math.ceil(bottom)) - y;
  // Markup uses one density for both axes, including screenshot rounding at fractional zoom.
  const size = { width: width / scaleX, height: height / scaleX };

  if (!ExtensionPickSchema.shape.size.safeParse(size).success) {
    throw new Error('The visible selection is too small or too large. Pick another element.');
  }

  return {
    x,
    y,
    width,
    height,
    size,
    box: {
      x: (left - x) / scaleX,
      y: (top - y) / scaleX,
      width: (right - left) / scaleX,
      height: (bottom - top) / scaleX,
    },
  };
};

export const cropElementImage = async (image: string, viewport: Size, box: Box) => {
  const bitmap = await decodeScreenshot(image);

  try {
    const crop = cropBounds(bitmap, viewport, box);
    const canvas = new OffscreenCanvas(crop.width, crop.height);
    const context = canvas.getContext('2d');

    if (!context) throw new Error('Chrome could not crop the screenshot. Try again.');

    context.drawImage(
      bitmap,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      crop.width,
      crop.height,
    );

    const blob = await canvas.convertToBlob({ type: 'image/png' });

    if (blob.size > Math.floor(MAX_EXTENSION_IMAGE / 4) * 3) {
      throw new Error('The cropped screenshot is too large. Pick a smaller element.');
    }

    return { image: await encodeScreenshot(blob), size: crop.size, box: crop.box };
  } finally {
    bitmap.close();
  }
};

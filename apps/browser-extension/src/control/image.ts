import { ExtensionPickSchema } from '@visor/shared/browser/browser-extension';
import { MAX_CONTROL_IMAGE } from '@visor/shared/browser/browser-extension-control';

import { decodeScreenshot, encodeScreenshot } from '../capture/image';

export const controlImage = async (image: string, assertAuthority: () => void) => {
  ExtensionPickSchema.shape.image.parse(image);
  assertAuthority();

  if (image.length <= MAX_CONTROL_IMAGE) return image;

  const bitmap = await decodeScreenshot(image);

  try {
    assertAuthority();
    let scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));

    for (let attempt = 0; attempt < 8; attempt++) {
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.floor(bitmap.width * scale)),
        Math.max(1, Math.floor(bitmap.height * scale)),
      );

      const context = canvas.getContext('2d');

      if (!context) throw new Error('Screenshot resizing is unavailable.');

      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const blob = await canvas.convertToBlob({ type: 'image/png' });

      assertAuthority();

      const encoded = await encodeScreenshot(blob);

      assertAuthority();

      if (encoded.length <= MAX_CONTROL_IMAGE) return encoded;

      scale *= Math.min(0.9, Math.sqrt(MAX_CONTROL_IMAGE / encoded.length) * 0.95);
    }

    throw new Error('Screenshot could not fit the control result limit.');
  } finally {
    bitmap.close();
  }
};

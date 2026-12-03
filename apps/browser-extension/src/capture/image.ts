import {
  EXTENSION_PICK_LIMITS,
  ExtensionPickSchema,
} from '@visor/shared/browser/browser-extension';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';

const MAX_PIXELS = 64 * 1024 * 1024;

export const validateImagePixels = ({ width, height }: BrowserPick['size']) => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > EXTENSION_PICK_LIMITS.dimension ||
    height > EXTENSION_PICK_LIMITS.dimension ||
    width * height > MAX_PIXELS
  ) {
    throw new Error(
      'The screenshot is too large or has invalid dimensions. Reduce the browser window and try again.',
    );
  }
};

export const decodeScreenshot = async (image: string) => {
  if (!ExtensionPickSchema.shape.image.safeParse(image).success) {
    throw new Error('Chrome returned an invalid screenshot. Try again.');
  }

  const bytes = Uint8Array.from(atob(image), (character) => character.charCodeAt(0));

  if (bytes.length < 24) throw new Error('Chrome returned an invalid PNG screenshot.');

  const header = new DataView(bytes.buffer);

  if (header.getUint32(12) !== 0x49_48_44_52) {
    throw new Error('Chrome returned an invalid PNG screenshot.');
  }

  validateImagePixels({ width: header.getUint32(16), height: header.getUint32(20) });

  return createImageBitmap(new Blob([bytes], { type: 'image/png' }));
};

export const encodeScreenshot = async (blob: Blob) => {
  const output = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];

  for (let offset = 0; offset < output.length; offset += 32_768) {
    chunks.push(String.fromCharCode(...output.subarray(offset, offset + 32_768)));
  }

  return btoa(chunks.join(''));
};

import {
  ATTACHED_IMAGE_QUALITY,
  ATTACHED_IMAGE_SIDE,
  attachesAsItIs,
  IMAGE_PROBLEMS,
  IMAGE_TYPES,
  MAX_IMAGE_LENGTH,
} from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';

import { blobBase64 } from '~/web/shared/blob-base64';

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, type, ATTACHED_IMAGE_QUALITY);
  });

// JPEG has no transparency and WebKit fills it with black, which hides dark text, so it goes on white.
const opaque = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext('2d');

  if (!context) return canvas;

  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);

  return canvas;
};

// Large screenshots are scaled down to WebP, or JPEG where the browser can't encode WebP, so messages stay small.
export const readImage = async (file: Blob): Promise<ImageAttachment> => {
  const type = IMAGE_TYPES.find((candidate) => candidate === file.type);

  if (!type) throw new Error(IMAGE_PROBLEMS.type);

  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;

  if (attachesAsItIs({ mimeType: type, width, height, bytes: file.size })) {
    bitmap.close();

    const data = await blobBase64(file);

    if (data.length > MAX_IMAGE_LENGTH) throw new Error(IMAGE_PROBLEMS.size);

    return { mimeType: type, data };
  }

  const scale = Math.min(1, ATTACHED_IMAGE_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');

  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const webp = await encode(canvas, 'image/webp');
  // WebKit can't encode WebP and quietly hands back a PNG, which can be too large, so it gets a JPEG.
  const blob = webp?.type === 'image/webp' ? webp : await encode(opaque(canvas), 'image/jpeg');
  const converted = IMAGE_TYPES.find((candidate) => candidate === blob?.type);

  if (!blob || !converted) throw new Error('The image could not be converted.');

  const data = await blobBase64(blob);

  if (data.length > MAX_IMAGE_LENGTH) throw new Error(IMAGE_PROBLEMS.size);

  return { mimeType: converted, data };
};

export const droppedFiles = (items: DataTransferItemList | FileList) =>
  (items instanceof FileList
    ? Array.from(items)
    : Array.from(items, (item) => (item.kind === 'file' ? item.getAsFile() : null))
  ).filter((file): file is File => Boolean(file));

export const imageFiles = (items: DataTransferItemList | FileList) =>
  droppedFiles(items).filter((file) => file.type.startsWith('image/'));

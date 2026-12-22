import {
  ATTACHED_IMAGE_QUALITY,
  ATTACHED_IMAGE_SIDE,
  attachesAsItIs,
  IMAGE_PROBLEMS,
  IMAGE_TYPES,
  MAX_IMAGE_LENGTH,
} from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';

const encoded = (mimeType: ImageAttachment['mimeType'], bytes: Uint8Array): ImageAttachment => {
  const data = bytes.toBase64();

  if (data.length > MAX_IMAGE_LENGTH) throw new Error(IMAGE_PROBLEMS.size);

  return { mimeType, data };
};

export const readImage = async (bytes: Uint8Array): Promise<ImageAttachment> => {
  const found = await new Bun.Image(bytes).metadata().catch(() => undefined);
  const mimeType = IMAGE_TYPES.find((type) => type === `image/${found?.format}`);

  if (!found || !mimeType) throw new Error(IMAGE_PROBLEMS.type);

  const { width, height } = found;

  if (attachesAsItIs({ mimeType, width, height, bytes: bytes.length })) {
    return encoded(mimeType, bytes);
  }

  const smaller = await new Bun.Image(bytes)
    .resize(ATTACHED_IMAGE_SIDE, ATTACHED_IMAGE_SIDE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: ATTACHED_IMAGE_QUALITY * 100 })
    .bytes();

  return encoded('image/webp', smaller);
};

export const hasClipboardImage = () => Bun.Image.hasClipboardImage();

export const readClipboard = async () => {
  const image = Bun.Image.fromClipboard();

  if (!image) throw new Error('There is no image on the clipboard.');

  return image.png().bytes();
};

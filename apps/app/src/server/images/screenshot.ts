import type { ToolExecutionResult } from '@earendil-works/pi-durable';
import { MAX_IMAGE_LENGTH } from '@visor/shared/images/attachments';

import { textOutput } from '@/server/tools/text-output';

import { sniffImageType } from './sniff';

// Models refuse bigger images once a conversation holds many of them.
const CHAT_IMAGE_SIZE = 2000;

/** An image shrunk to what a chat transcript carries, or undefined when photon can't read it. */
export const chatSizedImage = async (
  bytes: Uint8Array,
  mimeType: string,
  maxBytes = MAX_IMAGE_LENGTH,
) => {
  const { createNodePhotonImages } = await import('@earendil-works/pi-durable/images/node');
  const images = await createNodePhotonImages();

  return images.prepare(bytes, mimeType, {
    maxWidth: CHAT_IMAGE_SIZE,
    maxHeight: CHAT_IMAGE_SIZE,
    maxBytes,
  });
};

/** A prepared image as a tool's result. */
export const imageResult = ({
  mimeType,
  data,
}: {
  mimeType: string;
  data: string;
}): ToolExecutionResult => ({ output: [{ type: 'image', mimeType, data }] });

const failure = (message: string): ToolExecutionResult => ({
  isError: true,
  ...textOutput(message),
});

/** The size of the image a screenshot's result shows, which is what a model points into. */
export type ShownSize = { width: number; height: number };

/** Whether an untrusted image's size keeps its decoded memory bounded. */
export const decodable = ({ width, height }: ShownSize) =>
  width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 16_777_216;

/**
 * A JPEG's size from its frame header, read without decoding it, or undefined when no header comes
 * before the image data. Segments are skipped by their stated length, as a decoder does.
 */
export const jpegSize = (bytes: Buffer): ShownSize | undefined => {
  let at = 2;

  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;

    // Fill bytes and restart markers carry no length.
    if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd7)) at += marker === 0xff ? 1 : 2;
    // C4, C8 and CC sit among the frame headers but aren't any.
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    else if (marker === 0xd9 || marker === 0xda) return undefined;
    else at += 2 + bytes.readUInt16BE(at + 2);
  }

  return undefined;
};

/**
 * A base64 PNG screenshot as an image result, shrunk to what the transcript carries, with the size
 * it's shown at.
 */
export const sizedScreenshot = async (
  data: string,
  source: string,
  maxBytes?: number,
): Promise<{ result: ToolExecutionResult; size?: ShownSize }> => {
  const bytes = Buffer.from(data, 'base64');

  if (
    sniffImageType(bytes) !== 'image/png' ||
    bytes.length < 33 ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    return { result: failure(`${source} returned an invalid PNG.`) };

  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);

  // Bound decoded memory before handing an untrusted image to the decoder.
  if (!decodable({ width, height }))
    return { result: failure(`${source} returned unsupported image dimensions.`) };

  const prepared = await chatSizedImage(bytes, 'image/png', maxBytes);

  if (!prepared)
    return { result: failure(`${source} returned a PNG that is invalid or too large to show.`) };

  return {
    result: imageResult(prepared),
    size: prepared.resized?.to ?? { width, height },
  };
};

/** A browser's base64 PNG screenshot as an image result, shrunk to what the transcript carries. */
export const screenshotResult = async (data: string, source: string) =>
  (await sizedScreenshot(data, source)).result;

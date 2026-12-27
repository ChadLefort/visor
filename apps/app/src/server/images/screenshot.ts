import type { ToolExecutionResult } from '@earendil-works/pi-durable';
import { CHAT_IMAGE_SIDE, MAX_IMAGE_LENGTH } from '@visor/shared/images/attachments';

import { textOutput } from '~/server/tools/text-output';

import { imageProcessor } from './processor';
import { sniffImageType } from './sniff';

type Limits = { maxBytes?: number; size?: ShownSize };

export const chatSizedImage = (
  bytes: Uint8Array,
  mimeType: string,
  { maxBytes = MAX_IMAGE_LENGTH, size }: Limits = {},
) =>
  imageProcessor.prepare(bytes, mimeType, {
    maxWidth: Math.min(size?.width ?? CHAT_IMAGE_SIDE, CHAT_IMAGE_SIDE),
    maxHeight: Math.min(size?.height ?? CHAT_IMAGE_SIDE, CHAT_IMAGE_SIDE),
    maxBytes,
  });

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

export type ShownSize = { width: number; height: number };

export const decodable = ({ width, height }: ShownSize) =>
  width > 0 && height > 0 && width <= 16_384 && height <= 16_384 && width * height <= 16_777_216;

export const jpegSize = (bytes: Buffer): ShownSize | undefined => {
  let at = 2;

  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;

    // Fill bytes and restart markers carry no length.
    if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd7)) at += marker === 0xff ? 1 : 2;
    // C4, C8 and CC sit among the frame headers but aren't any.
    else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    } else if (marker === 0xd9 || marker === 0xda) return undefined;
    else at += 2 + bytes.readUInt16BE(at + 2);
  }

  return undefined;
};

export const sizedScreenshot = async (
  data: string,
  source: string,
  limits: Limits = {},
): Promise<{ result: ToolExecutionResult; size?: ShownSize }> => {
  const bytes = Buffer.from(data, 'base64');

  if (
    sniffImageType(bytes) !== 'image/png' ||
    bytes.length < 33 ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    return { result: failure(`${source} returned an invalid PNG.`) };
  }

  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);

  // Bound decoded memory before handing an untrusted image to the decoder.
  if (!decodable({ width, height })) {
    return { result: failure(`${source} returned unsupported image dimensions.`) };
  }

  const prepared = await chatSizedImage(bytes, 'image/png', limits);

  if (!prepared) {
    return { result: failure(`${source} returned a PNG that is invalid or too large to show.`) };
  }

  return {
    result: imageResult(prepared),
    size: prepared.resized?.to ?? { width, height },
  };
};

export const screenshotResult = async (data: string, source: string) =>
  (await sizedScreenshot(data, source)).result;

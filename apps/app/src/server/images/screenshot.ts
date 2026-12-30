import type { ToolExecutionResult } from '@earendil-works/pi-durable';
import { CHAT_IMAGE_SIDE, MAX_IMAGE_LENGTH } from '@visor/shared/images/attachments';

import { textOutput } from '~/server/tools/text-output';

import { readImageDimensions } from './dimensions';
import { imageProcessor } from './processor';
import { sniffImageType } from './sniff';

export const chatSizedImage = (bytes: Uint8Array, mimeType: string, size?: ShownSize) =>
  imageProcessor.prepare(bytes, mimeType, {
    maxWidth: Math.min(size?.width ?? CHAT_IMAGE_SIDE, CHAT_IMAGE_SIDE),
    maxHeight: Math.min(size?.height ?? CHAT_IMAGE_SIDE, CHAT_IMAGE_SIDE),
    maxBytes: MAX_IMAGE_LENGTH,
  });

const imageResult = ({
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

export const sizedScreenshot = async (
  data: string,
  source: string,
  shownAt?: ShownSize,
): Promise<{ result: ToolExecutionResult; size?: ShownSize }> => {
  const bytes = Buffer.from(data, 'base64');

  const shown = sniffImageType(bytes) === 'image/png' ? readImageDimensions(data) : undefined;

  if (!shown) return { result: failure(`${source} returned an invalid PNG.`) };

  // Bound decoded memory before handing an untrusted image to the decoder.
  if (!decodable(shown)) {
    return { result: failure(`${source} returned unsupported image dimensions.`) };
  }

  const prepared = await chatSizedImage(bytes, 'image/png', shownAt);

  if (!prepared) {
    return { result: failure(`${source} returned a PNG that is invalid or too large to show.`) };
  }

  return {
    result: imageResult(prepared),
    size: prepared.resized?.to ?? shown,
  };
};

export const screenshotResult = async (data: string, source: string) =>
  (await sizedScreenshot(data, source)).result;

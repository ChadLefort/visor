import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import { ROOT } from './renders';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// oxlint-disable-next-line visor/comments
// Bun's deflate encoder changes between releases (1.4.6 replaced zlib-ng), so the same pixels can
// compress to different bytes. A PNG is compared by its chunks with the image data inflated.
const decodedPng = (bytes: Buffer) => {
  const parts: Buffer[] = [];
  const image: Buffer[] = [];

  for (let at = PNG_SIGNATURE.length; at + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);

    if (type.toString('ascii') === 'IDAT') image.push(data);
    else parts.push(type, data);

    at += length + 12;
  }

  return Buffer.concat([...parts, inflateSync(Buffer.concat(image))]);
};

const isPng = (bytes: Buffer) => bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);

export const sameBytes = (actual: Buffer, expected: Buffer) =>
  actual.equals(expected) ||
  (isPng(actual) && isPng(expected) && decodedPng(actual).equals(decodedPng(expected)));

export const sameContents = (path: string, contents: string | Uint8Array) => {
  try {
    return sameBytes(readFileSync(join(ROOT, path)), Buffer.from(contents));
  } catch {
    return false;
  }
};

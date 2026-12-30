import { inflateSync } from 'node:zlib';

export type Rgba = { width: number; height: number; pixels: Uint8Array };

// oxlint-disable-next-line visor/comments -- how Bun writes PNGs, which its docs don't promise
// Without compression Bun writes 8-bit RGBA rows with no filter, so anything else is refused.
export const readPixels = async (image: Bun.Image): Promise<Rgba> => {
  const png = await image.png({ compressionLevel: 0 }).bytes();
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const data: Uint8Array[] = [];

  for (let at = 8; at < png.length; at += view.getUint32(at) + 12) {
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));

    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + view.getUint32(at)));
  }

  const rows = inflateSync(Buffer.concat(data));
  const rowBytes = width * 4;

  if (rows.length !== (rowBytes + 1) * height) throw new Error("Bun wrote a PNG this can't read.");

  const pixels = new Uint8Array(rowBytes * height);

  for (let y = 0; y < height; y++) {
    const start = y * (rowBytes + 1);

    if (rows[start] !== 0) throw new Error("Bun wrote a PNG this can't read.");

    pixels.set(rows.subarray(start + 1, start + 1 + rowBytes), y * rowBytes);
  }

  return { width, height, pixels };
};

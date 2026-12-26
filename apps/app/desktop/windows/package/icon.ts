import { appIconPng } from '@visor/brand/image.node';

const SIZES = [16, 32, 48, 256];
const HEADER = 6;
const ENTRY = 16;

export const appIco = () => {
  const images = SIZES.map((size) => ({ size, png: appIconPng(size) }));
  const directory = Buffer.alloc(HEADER + ENTRY * images.length);
  let offset = directory.length;

  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);

  images.forEach(({ size, png }, index) => {
    const entry = HEADER + ENTRY * index;

    // oxlint-disable-next-line visor/comments -- the icon format writes 256 as 0, since a side is one byte
    directory.set([size % 256, size % 256], entry);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });

  return Buffer.concat([directory, ...images.map(({ png }) => png)]);
};

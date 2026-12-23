import { crc32, deflateSync } from 'node:zlib';

const SIZE = 128;
const ORANGE = [217, 83, 30, 255];
const WHITE = [255, 255, 255, 255];
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const uint32 = (value: number) => {
  const bytes = Buffer.alloc(4);

  bytes.writeUInt32BE(value);

  return bytes;
};

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data]);

  return Buffer.concat([uint32(data.length), body, uint32(crc32(body))]);
};

const row = (y: number) => [
  0,
  ...Array.from({ length: SIZE }, (_, x) =>
    Math.hypot(x - SIZE / 2, y - SIZE / 2) < 40 ? ORANGE : WHITE,
  ).flat(),
];

// oxlint-disable-next-line visor/comments -- Claude refuses a chat that holds a broken picture
// A real PNG, since a broken one ends the chat.
export const ORANGE_DISC = Buffer.concat([
  SIGNATURE,
  chunk('IHDR', Buffer.concat([uint32(SIZE), uint32(SIZE), Buffer.from([8, 6, 0, 0, 0])])),
  chunk('IDAT', deflateSync(Buffer.from(Array.from({ length: SIZE }, (_, y) => row(y)).flat()))),
  chunk('IEND', Buffer.alloc(0)),
]);

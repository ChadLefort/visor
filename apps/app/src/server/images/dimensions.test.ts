import { expect, test } from 'bun:test';

import { readImageDimensions } from './dimensions';

const dimensionsOf = (bytes: Uint8Array) =>
  readImageDimensions(Buffer.from(bytes).toString('base64'));

const uint16 = (value: number, little = false) =>
  little ? [value & 0xff, (value >> 8) & 0xff] : [(value >> 8) & 0xff, value & 0xff];

const uint32 = (value: number, little = false) =>
  little
    ? [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff]
    : [(value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];

const ascii = (text: string) => [...Buffer.from(text, 'ascii')];

const tiffExif = (orientation: number, little: boolean) =>
  new Uint8Array([
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...uint16(0x2a, little),
    ...uint32(8, little),
    ...uint16(1, little),
    ...uint16(0x01_12, little),
    ...uint16(3, little),
    ...uint32(1, little),
    ...uint16(orientation, little),
    0x00,
    0x00,
    ...uint32(0, little),
  ]);

const pngChunk = (type: string, body: Uint8Array) =>
  new Uint8Array([...uint32(body.length), ...ascii(type), ...body, 0, 0, 0, 0]);

const makePng = (width: number, height: number, exif?: Uint8Array, pixels?: Uint8Array) => {
  const ihdr = new Uint8Array([...uint32(width), ...uint32(height), 8, 2, 0, 0, 0]);

  return Buffer.concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    ...(exif ? [pngChunk('eXIf', exif)] : []),
    ...(pixels ? [pngChunk('IDAT', pixels)] : []),
    pngChunk('IEND', new Uint8Array()),
  ]);
};

const makeJpeg = (
  width: number,
  height: number,
  { sof = 0xc0, exif, thumbnail = 0 }: { sof?: number; exif?: Uint8Array; thumbnail?: number } = {},
) => {
  const app1 = exif
    ? new Uint8Array([
        0xff,
        0xe1,
        ...uint16(2 + 6 + exif.length + thumbnail),
        ...ascii('Exif'),
        0,
        0,
        ...exif,
        ...new Uint8Array(thumbnail),
      ])
    : new Uint8Array();

  const frame = new Uint8Array([
    0xff,
    sof,
    ...uint16(11),
    8,
    ...uint16(height),
    ...uint16(width),
    1,
    1,
    0x11,
    0,
  ]);

  return Buffer.concat([new Uint8Array([0xff, 0xd8]), app1, frame, new Uint8Array([0xff, 0xd9])]);
};

const makeGif = (width: number, height: number, header = 'GIF89a') =>
  new Uint8Array([...ascii(header), ...uint16(width, true), ...uint16(height, true)]);

const riffChunk = (fourcc: string, body: Uint8Array) =>
  Buffer.concat([
    new Uint8Array([...ascii(fourcc), ...uint32(body.length, true)]),
    body,
    body.length & 1 ? new Uint8Array([0]) : new Uint8Array(),
  ]);

const makeWebp = (chunks: Uint8Array[]) => {
  const payload = Buffer.concat(chunks);

  return Buffer.concat([
    new Uint8Array([...ascii('RIFF'), ...uint32(4 + payload.length, true), ...ascii('WEBP')]),
    payload,
  ]);
};

test('reads PNG dimensions and applies PNG eXIf orientation', () => {
  expect(dimensionsOf(makePng(1200, 800))).toEqual({ width: 1200, height: 800 });
  expect(dimensionsOf(makePng(1200, 800, tiffExif(6, true)))).toEqual({
    width: 800,
    height: 1200,
  });
  expect(dimensionsOf(makePng(1200, 800, tiffExif(3, false)))).toEqual({
    width: 1200,
    height: 800,
  });
});

test('reads baseline and progressive JPEG dimensions and applies EXIF orientation in both endiannesses', () => {
  expect(dimensionsOf(makeJpeg(1600, 900))).toEqual({ width: 1600, height: 900 });
  expect(dimensionsOf(makeJpeg(1024, 768, { sof: 0xc2 }))).toEqual({
    width: 1024,
    height: 768,
  });

  for (const orientation of [1, 2, 3, 4]) {
    expect(dimensionsOf(makeJpeg(400, 300, { exif: tiffExif(orientation, true) }))).toEqual({
      width: 400,
      height: 300,
    });
  }

  for (const orientation of [5, 6, 7, 8]) {
    expect(dimensionsOf(makeJpeg(400, 300, { exif: tiffExif(orientation, false) }))).toEqual({
      width: 300,
      height: 400,
    });
  }
});

test('reads GIF87a and GIF89a dimensions', () => {
  expect(dimensionsOf(makeGif(320, 240, 'GIF87a'))).toEqual({ width: 320, height: 240 });
  expect(dimensionsOf(makeGif(64, 48, 'GIF89a'))).toEqual({ width: 64, height: 48 });
});

test('reads WebP VP8, VP8L, and VP8X dimensions including EXIF orientation', () => {
  const vp8 = makeWebp([
    riffChunk(
      'VP8 ',
      new Uint8Array([
        0x00,
        0x00,
        0x00,
        0x9d,
        0x01,
        0x2a,
        ...uint16(640, true),
        ...uint16(480, true),
      ]),
    ),
  ]);

  expect(dimensionsOf(vp8)).toEqual({ width: 640, height: 480 });

  const bits = (512 - 1) | ((384 - 1) << 14);
  const vp8l = makeWebp([riffChunk('VP8L', new Uint8Array([0x2f, ...uint32(bits, true)]))]);

  expect(dimensionsOf(vp8l)).toEqual({ width: 512, height: 384 });

  const vp8xBody = new Uint8Array([
    0x08,
    0,
    0,
    0,
    (800 - 1) & 0xff,
    ((800 - 1) >> 8) & 0xff,
    ((800 - 1) >> 16) & 0xff,
    (600 - 1) & 0xff,
    ((600 - 1) >> 8) & 0xff,
    ((600 - 1) >> 16) & 0xff,
  ]);

  const vp8x = makeWebp([riffChunk('VP8X', vp8xBody), riffChunk('EXIF', tiffExif(8, true))]);

  expect(dimensionsOf(vp8x)).toEqual({ width: 600, height: 800 });
});

test('reads large pictures whose headers sit past the first few kilobytes', () => {
  const pixels = new Uint8Array(200_000);

  expect(dimensionsOf(makePng(1200, 800, tiffExif(6, true), pixels))).toEqual({
    width: 800,
    height: 1200,
  });

  expect(dimensionsOf(makeJpeg(400, 300, { exif: tiffExif(6, false), thumbnail: 60_000 }))).toEqual(
    { width: 300, height: 400 },
  );

  const vp8xBody = new Uint8Array([0x08, 0, 0, 0, 99, 0, 0, 49, 0, 0]);

  const vp8x = makeWebp([
    riffChunk('VP8X', vp8xBody),
    riffChunk('VP8 ', new Uint8Array(100_000)),
    riffChunk('EXIF', tiffExif(6, true)),
  ]);

  expect(dimensionsOf(vp8x)).toEqual({ width: 50, height: 100 });
});

test('returns undefined for truncated or non-image bytes', () => {
  expect(dimensionsOf(new Uint8Array())).toBeUndefined();
  expect(dimensionsOf(new TextEncoder().encode('hello'))).toBeUndefined();
  expect(dimensionsOf(makePng(100, 100).subarray(0, 16))).toBeUndefined();
  expect(dimensionsOf(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeUndefined();
});

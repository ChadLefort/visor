import { afterAll, beforeEach, expect, test } from 'bun:test';

import { chromeFixture } from '../testing/chrome.fixture';
import { cropElementImage } from './crop';
import { mockCropGraphics, screenshotFixture } from './crop.fixture';
import { createCapture } from './screenshot';

const graphics = mockCropGraphics();
const viewport = { width: 800, height: 600 };
const box = { x: 20, y: 30, width: 50, height: 40 };

afterAll(graphics.restore);
beforeEach(() => {
  graphics.state.decoded = 0;
  graphics.state.closed = 0;
  graphics.state.canvases = [];
  graphics.state.draws = [];
  graphics.state.onEncode = async () => {};
  graphics.state.onBuffer = async () => {};
});

test('oversized decoded PNG dimensions are rejected before image allocation', async () => {
  for (const [width, height] of [
    [0, 1200],
    [16385, 1200],
    [16384, 16384],
  ] as const) {
    const bytes = Uint8Array.from(atob(screenshotFixture()), (character) =>
      character.charCodeAt(0),
    );

    const header = new DataView(bytes.buffer);

    header.setUint32(16, width);
    header.setUint32(20, height);
    await expect(
      cropElementImage(btoa(String.fromCharCode(...bytes)), viewport, box),
    ).rejects.toThrow('dimensions');
  }

  expect(graphics.state.decoded).toBe(0);
});

test.each(['not base64', 'iVBORw0KGgoAAAAAAAAA'])(
  'invalid PNG input fails without decoding: %s',
  async (image) => {
    await expect(cropElementImage(image, viewport, box)).rejects.toThrow('invalid');
    expect(graphics.state.decoded).toBe(0);
  },
);

test.each([
  { ...box, x: Number.NaN },
  { ...box, height: Number.POSITIVE_INFINITY },
  { ...box, width: 16385 },
])('invalid crop bounds release the decoded bitmap: %j', async (bounds) => {
  await expect(cropElementImage(screenshotFixture(), viewport, bounds)).rejects.toThrow('bounds');
  expect(graphics.state.closed).toBe(1);
});

test.each(['encode', 'buffer'])(
  'failure during %s releases the bitmap and returns no image',
  async (boundary) => {
    const fail = async () => {
      throw new Error('Fixture conversion failed');
    };

    if (boundary === 'encode') graphics.state.onEncode = fail;
    else graphics.state.onBuffer = fail;

    await expect(cropElementImage(screenshotFixture(), viewport, box)).rejects.toThrow(
      'Fixture conversion failed',
    );
    expect(graphics.state.closed).toBe(1);
  },
);

test('successful crop releases the decoded bitmap', async () => {
  expect(await cropElementImage(screenshotFixture(), viewport, box)).toMatchObject({
    size: { width: 50, height: 40 },
    box: { x: 0, y: 0, width: 50, height: 40 },
  });
  expect(graphics.state.closed).toBe(1);
});

// A 6 by 4 CSS pixel page captured at twice its density, as crop.browser.ts draws for real.
const page = { width: 6, height: 4 };
const hiDpi = () => screenshotFixture(12, 8);

test.each([
  {
    box: { x: -0.75, y: -0.5, width: 2, height: 2 },
    x: 0,
    y: 0,
    width: 3,
    height: 3,
    outline: { x: 0, y: 0, width: 1.25, height: 1.5 },
  },
  {
    box: { x: 5.25, y: 3.25, width: 2, height: 2 },
    x: 10,
    y: 6,
    width: 2,
    height: 2,
    outline: { x: 0.25, y: 0.25, width: 0.75, height: 0.75 },
  },
])('partially clipped selection retains exactly the visible edge pixels: %j', async (fixture) => {
  const { x, y, width, height } = fixture;
  const result = await cropElementImage(hiDpi(), page, fixture.box);

  expect(graphics.state.canvases).toEqual([{ width, height }]);
  expect(graphics.state.draws).toEqual([[x, y, width, height, 0, 0, width, height]]);
  expect(result.box).toEqual(fixture.outline);
  expect(result.size).toEqual({ width: width / 2, height: height / 2 });
});

test('fractional zoom uses both decoded pixel ratios and preserves markup aspect ratio', async () => {
  const result = await cropElementImage(screenshotFixture(13, 9), page, {
    x: 1.25,
    y: 0.75,
    width: 2.1,
    height: 1.5,
  });

  expect(graphics.state.canvases).toEqual([{ width: 6, height: 5 }]);
  expect(graphics.state.draws).toEqual([[2, 1, 6, 5, 0, 0, 6, 5]]);
  expect(6 / result.size.width).toBeCloseTo(5 / result.size.height);
  expect(result.box?.y).toBeCloseTo(((0.75 * 9) / 4 - 1) / (13 / 6));
  expect(result.box?.height).toBeCloseTo((1.5 * (9 / 4)) / (13 / 6));
});

test.each([
  { x: 6, y: 0, width: 2, height: 2 },
  { x: 0, y: 4, width: 2, height: 2 },
  { x: 0, y: 0, width: 0, height: 2 },
  { x: 0, y: 0, width: -1, height: 2 },
  { x: 0, y: 0, width: 16385, height: 2 },
])('empty, invisible or oversized element bounds fail safely: %j', async (bounds) => {
  await expect(cropElementImage(hiDpi(), page, bounds)).rejects.toThrow('Pick');
  expect(graphics.state.canvases).toEqual([]);
  expect(graphics.state.closed).toBe(1);
});

test('page capture preserves the original PNG byte-for-byte and full CSS viewport size', async () => {
  const f = chromeFixture();
  const image = hiDpi();

  f.state.viewport = { ...page, scrollX: 0, scrollY: 0 };
  f.state.screenshotImage = image;

  const pick = await createCapture(f.api).capture(
    {
      tabId: 1,
      sourceOrigin: 'https://source.test',
      pairingId: f.pairingId,
      receiverId: f.receiverId,
      origin: 'http://localhost:3141',
      key: 'chat:1',
      title: 'Conversation',
    },
    { assertAuthority: () => {} },
  );

  expect(pick.image).toBe(image);
  expect(pick.kind).toBe('view');
  expect(pick.box).toBeUndefined();
  expect(pick.size).toEqual(page);
  expect(graphics.state.decoded).toBe(0);
});

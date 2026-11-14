import { afterAll, beforeEach, expect, test } from 'bun:test';

import { mockCropGraphics, screenshotFixture } from '../capture/crop.fixture';
import { controlImage } from './image';

const graphics = mockCropGraphics();
const large = () => screenshotFixture() + 'A'.repeat(2_000_000);

afterAll(graphics.restore);
beforeEach(() => {
  graphics.state.decoded = 0;
  graphics.state.closed = 0;
  graphics.state.onEncode = async () => {};
});

test('control preserves a PNG that already fits without decoding it', async () => {
  const image = screenshotFixture();

  expect(await controlImage(image, () => {})).toBe(image);
  expect(graphics.state.decoded).toBe(0);
});

test('resizing releases its bitmap on success and encoding failure', async () => {
  expect(await controlImage(large(), () => {})).toBe(screenshotFixture());
  expect(graphics.state.closed).toBe(1);
  graphics.state.onEncode = async () => {
    throw new Error('Encoding failed');
  };
  await expect(controlImage(large(), () => {})).rejects.toThrow('Encoding failed');
  expect(graphics.state.closed).toBe(2);
});

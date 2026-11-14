import { expect, test } from 'bun:test';

import { encodePng, paint } from './png.fixture';
import { subjectCenter, subjectFocus } from './subject';

// The same noise each run.
const noise = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;

    return state / 2 ** 31;
  };
};

const within = (x: number, y: number, [cx, cy]: readonly [number, number], r: number) =>
  (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;

const asJpeg = (png: Uint8Array) => new Bun.Image(png).jpeg({ quality: 85 }).bytes();

test('a bright blob low in a tall dark photo is its subject', async () => {
  const random = noise(1);

  const photo = paint(600, 1000, (x, y) => {
    if (within(x, y, [300, 760], 90)) return [230, 200, 150];

    const grain = Math.round(random() * 12);

    return [30 + grain, 28 + grain, 34 + grain];
  });

  const focus = await subjectFocus(await asJpeg(encodePng(photo)));

  expect(focus?.[0]).toBeCloseTo(0.5, 1);
  expect(focus?.[1]).toBeCloseTo(0.76, 1);
});

test('a cat-colored blob to one side of a wide photo on a plain floor is its subject', async () => {
  const random = noise(2);

  const photo = paint(1000, 600, (x, y) => {
    if (within(x, y, [220, 330], 110)) {
      const stripe = Math.floor(x / 14) % 2 ? 40 : 0;

      return [170 - stripe, 120 - stripe, 70 - stripe];
    }

    const grain = Math.round(random() * 10);

    return [180 + grain, 180 + grain, 175 + grain];
  });

  const focus = await subjectFocus(encodePng(photo));

  expect(focus?.[0]).toBeCloseTo(0.22, 1);
  expect(focus?.[1]).toBeCloseTo(0.55, 1);
});

test('a dark cat on a striped sofa is the subject, not the stripes', async () => {
  const photo = paint(1000, 750, (x, y) => {
    if (within(x, y, [600, 500], 120)) return [40, 40, 40];

    return Math.floor(y / 30) % 2 ? [150, 40, 40] : [170, 60, 60];
  });

  const focus = await subjectFocus(await asJpeg(encodePng(photo)));

  expect(focus?.[0]).toBeCloseTo(0.6, 1);
  expect(focus?.[1]).toBeCloseTo(0.67, 1);
});

test('even noise has no subject', async () => {
  const random = noise(3);

  const photo = paint(800, 600, () => {
    const at = random();

    return [Math.round(at * 255), Math.round(random() * 255), Math.round((1 - at) * 255)];
  });

  expect(await subjectFocus(encodePng(photo))).toBeUndefined();
});

test('a horizon has no subject', async () => {
  const random = noise(4);

  const photo = paint(1000, 600, (_x, y) => {
    if (y < 270) return [110 + Math.round(y / 6), 160 + Math.round(y / 8), 230];

    const grain = Math.round(random() * 40);

    return [60 + grain, 120 + grain, 50 + grain];
  });

  expect(await subjectFocus(await asJpeg(encodePng(photo)))).toBeUndefined();
});

test('a plain picture has nothing standing out', () => {
  expect(subjectCenter(paint(64, 48, () => [90, 90, 90]))).toBeUndefined();
});

test('a picture that is not an image is refused', async () => {
  await expect(subjectFocus(new Uint8Array([1, 2, 3]))).rejects.toThrow();
});

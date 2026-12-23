import { expect, it } from 'bun:test';
import { inflateSync } from 'node:zlib';

import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { appIconPng, iconPng, mascotIconPng } from './image.node';

const [GROUND_RED = 0] = channels(ONE_DARK.bg);
const [SHELL_RED = 0] = channels(ONE_DARK.text);

const read = (png: Uint8Array) => {
  const bytes = Buffer.from(png);
  const width = bytes.readUInt32BE(16);
  const rows = inflateSync(bytes.subarray(bytes.indexOf('IDAT') + 4, bytes.indexOf('IEND') - 8));

  const at = (x: number, y: number) => {
    const start = y * (width * 4 + 1) + 1 + x * 4;

    return [...rows.subarray(start, start + 4)];
  };

  return { width, at };
};

const middleOfSphere = (png: Uint8Array) => {
  const { width, at } = read(png);
  const [across, down]: [number[], number[]] = [[], []];

  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const [red = 0, , , shown = 0] = at(x, y);

      if (shown > 128 && red > (GROUND_RED + SHELL_RED) / 3) {
        across.push(x);
        down.push(y);
      }
    }
  }

  return [across, down].map(
    (places) => (Math.min(...places) + Math.max(...places) + 1) / 2 / width,
  );
};

it("puts the sphere in the middle of every icon's tile", () => {
  for (const icon of [
    iconPng(180),
    ...[64, 128, 256].map(appIconPng),
    ...[48, 96, 192].map(mascotIconPng),
  ]) {
    for (const middle of middleOfSphere(icon)) expect(Math.abs(middle - 0.5)).toBeLessThan(0.03);
  }
});

it('rounds the Dock icon inside its margin and fills a square icon to its corners', () => {
  expect(read(appIconPng(128)).at(14, 14)[3]).toBe(0);
  expect(read(iconPng(128)).at(0, 0)).toEqual([...channels(ONE_DARK.bg), 255]);
});

it("draws a theme's icon in its own colors", () => {
  const { at } = read(iconPng(72, { colors: { accent: '#8839ef', background: '#eff1f5' } }));

  expect(at(0, 0)).toEqual([...channels('#eff1f5'), 255]);
  expect(at(36, 41)).toEqual([...channels('#8839ef'), 255]);
});

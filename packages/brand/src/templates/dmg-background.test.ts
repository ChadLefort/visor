import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { DMG_BACKGROUND, DMG_WINDOW } from './dmg-background';

const settings = await Bun.file(
  join(import.meta.dir, '../../../../apps/app/desktop/dmg-settings.py'),
).text();

// An icon_locations entry, keyed by a quoted file name or by the app's `name` variable.
const iconAt = (key: string) => {
  const line = settings.split('\n').find((text) => text.trimStart().startsWith(`${key}: (`));
  const [, x, y] = /\((\d+), (\d+)\)/.exec(line ?? '') ?? [];

  return [Number(x), Number(y)];
};

test("Finder opens the DMG's window at the size the background lays its tiles out in", () => {
  const [, width, height] =
    /^window_rect = \(\(\d+, \d+\), \((\d+), (\d+)\)\)$/m.exec(settings) ?? [];

  expect([Number(width), Number(height)]).toEqual([DMG_WINDOW.width, DMG_WINDOW.height]);
});

test("Visor.app and Applications sit on the background's tiles", () => {
  expect([iconAt('name'), iconAt('"Applications"')]).toEqual(
    DMG_WINDOW.icons.map((x) => [x, DMG_WINDOW.iconY]),
  );
});

test("the files dmgbuild adds sit outside the window, on the background's far corner", () => {
  for (const [x = 0, y = 0] of [iconAt('".background.tiff"'), iconAt('".VolumeIcon.icns"')]) {
    expect(x > DMG_WINDOW.width && x < DMG_BACKGROUND.width).toBe(true);
    expect(y > DMG_WINDOW.height && y < DMG_BACKGROUND.height).toBe(true);
  }
});

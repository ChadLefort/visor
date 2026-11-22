import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { ASSETS, colorSets, drawnSets, FILE_ICONS, fileIconsJson } from './ios-icons';

// The pictures themselves need a browser to draw, so these check what the script decides without one.

test("the Code tree's file icons are what tooling/ios-icons.ts makes", async () => {
  expect(await Bun.file(FILE_ICONS).text()).toBe(await fileIconsJson());
});

test("the app's colour sets are One Dark's, as tooling/ios-icons.ts sets them", async () => {
  for (const [folder, contents] of Object.entries(colorSets()))
    expect(await Bun.file(join(folder, 'Contents.json')).json()).toEqual(contents);
});

test('the app has every icon tooling/ios-icons.ts draws, and none it no longer does', async () => {
  const sets = (await readdir(ASSETS)).filter(
    (name) => name !== 'Contents.json' && !name.endsWith('.colorset'),
  );

  expect(sets.toSorted()).toEqual(drawnSets().toSorted());
});

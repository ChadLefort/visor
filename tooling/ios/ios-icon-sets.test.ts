import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { colorSets, drawnSets, FILE_ICONS, fileIconsJson } from './ios-icon-sets';

test("the Code tree's file icons are what tooling/ios/ios-icons.ts makes", async () => {
  expect(await Bun.file(FILE_ICONS).text()).toBe(await fileIconsJson());
});

test("the app's colour sets are One Dark's, as tooling/ios/ios-icons.ts sets them", async () => {
  for (const [directory, contents] of Object.entries(colorSets())) {
    expect(await Bun.file(join(directory, 'Contents.json')).json()).toEqual(contents);
  }
});

test('the apps have every icon tooling/ios/ios-icons.ts draws, and none it no longer does', async () => {
  for (const [catalog, drawn] of Object.entries(drawnSets())) {
    const sets = (await readdir(catalog)).filter(
      (name) => name !== 'Contents.json' && !name.endsWith('.colorset'),
    );

    expect(sets.toSorted()).toEqual(drawn.map(({ name }) => name).toSorted());
  }
});

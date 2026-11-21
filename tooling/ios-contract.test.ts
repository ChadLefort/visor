import { expect, test } from 'bun:test';
import { join } from 'node:path';

import {
  GLYPH_FONT,
  IOS_CONTRACT,
  IOS_GLYPH_FONT,
  IOS_MONO_FONT,
  iosContract,
  MONO_FONT,
} from './ios-contract';
import { ROOT } from './repo';

test("the iPhone app's tool catalog is what tooling/ios-contract.ts makes", async () => {
  expect(await Bun.file(join(ROOT, IOS_CONTRACT)).text()).toBe(iosContract());
});

test("the iPhone app's JetBrains Mono is the design system's", async () => {
  const shipped = await Bun.file(join(ROOT, MONO_FONT)).bytes();

  expect(await Bun.file(join(ROOT, IOS_MONO_FONT)).bytes()).toEqual(shipped);
});

test("the iPhone terminal's Nerd Font glyphs are the web terminal's", async () => {
  const shipped = await Bun.file(join(ROOT, GLYPH_FONT)).bytes();

  expect(await Bun.file(join(ROOT, IOS_GLYPH_FONT)).bytes()).toEqual(shipped);
});

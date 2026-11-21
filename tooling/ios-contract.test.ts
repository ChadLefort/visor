import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { IOS_CONTRACT, IOS_MONO_FONT, iosContract, MONO_FONT } from './ios-contract';
import { ROOT } from './repo';

test("the iPhone app's tool catalog is what tooling/ios-contract.ts makes", async () => {
  expect(await Bun.file(join(ROOT, IOS_CONTRACT)).text()).toBe(iosContract());
});

test("the iPhone app's JetBrains Mono is the design system's", async () => {
  const shipped = await Bun.file(join(ROOT, MONO_FONT)).bytes();

  expect(await Bun.file(join(ROOT, IOS_MONO_FONT)).bytes()).toEqual(shipped);
});

import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { MAX_UPLOADS } from '@visor/shared/composer/uploads';
import { IMAGE_REFS_HEADER, IMAGE_REFS_VALUE, MAX_IMAGES } from '@visor/shared/images/attachments';
import { VISOR_SERVICE } from '@visor/shared/sharing/network-names';

import { ROOT } from '../repo';
import {
  GLYPH_FONT,
  GLYPH_LICENSE,
  IOS_CONTRACT,
  IOS_GLYPH_FONT,
  IOS_GLYPH_LICENSE,
  IOS_MONO_FONT,
  iosContract,
  MONO_FONT,
} from './ios-contract';

test("the iPhone app's contract is what tooling/ios/ios-contract.ts makes", async () => {
  const generated = iosContract();

  expect(await Bun.file(join(ROOT, IOS_CONTRACT)).text()).toBe(generated);
  expect(JSON.parse(generated).imageRefs).toEqual({
    header: IMAGE_REFS_HEADER,
    value: IMAGE_REFS_VALUE,
  });
});

test('the iPhone app may browse for the service other Visors advertise', async () => {
  const plist = await Bun.file(join(ROOT, 'apps/ios/Visor/Info.plist')).text();

  expect(plist).toContain(`<string>${VISOR_SERVICE}</string>`);
});

test('the share sheet offers Visor for as many pictures and files as a message takes', async () => {
  const plist = await Bun.file(join(ROOT, 'apps/ios/VisorShare/Info.plist')).text();

  const most = (kind: string) =>
    Number(
      plist.match(
        new RegExp(
          `<key>NSExtensionActivationSupports${kind}WithMaxCount</key>\\s*<integer>(\\d+)</integer>`,
        ),
      )?.[1],
    );

  expect(most('Image')).toBe(MAX_IMAGES);
  expect(most('File')).toBe(MAX_UPLOADS);
});

test("the iPhone app's JetBrains Mono is the design system's", async () => {
  const shipped = await Bun.file(join(ROOT, MONO_FONT)).bytes();

  expect(await Bun.file(join(ROOT, IOS_MONO_FONT)).bytes()).toEqual(shipped);
});

test("the iPhone terminal's Nerd Font glyphs are the web terminal's", async () => {
  const shipped = await Bun.file(join(ROOT, GLYPH_FONT)).bytes();

  expect(await Bun.file(join(ROOT, IOS_GLYPH_FONT)).bytes()).toEqual(shipped);
});

test("the iPhone app's Nerd Fonts licence is the design system's", async () => {
  const shipped = await Bun.file(join(ROOT, GLYPH_LICENSE)).text();

  expect(await Bun.file(join(ROOT, IOS_GLYPH_LICENSE)).text()).toBe(shipped);
});

import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { MAX_UPLOADS } from '@visor/shared/composer/uploads';
import { IMAGE_REFS_HEADER, IMAGE_REFS_VALUE, MAX_IMAGES } from '@visor/shared/images/attachments';
import { VISOR_SERVICE } from '@visor/shared/sharing/network-names';

import { ROOT } from '../repo';
import { FONT_FILES, FONTS, IOS_CONTRACT, IOS_FONTS, iosContract } from './ios-contract';

test("the iPhone app's contract is what tooling/ios/ios-contract.ts makes", async () => {
  const generated = iosContract();

  expect(await Bun.file(join(ROOT, IOS_CONTRACT)).text()).toBe(generated);
  expect(JSON.parse(generated).imageRefs).toEqual({
    header: IMAGE_REFS_HEADER,
    value: IMAGE_REFS_VALUE,
  });
});

const VISORKIT = 'packages/apple/VisorKit';

const openEnums = async () => {
  const names: string[] = [];

  for await (const path of new Bun.Glob('**/*.swift').scan({
    cwd: join(ROOT, VISORKIT, 'Sources/VisorKit'),
  })) {
    const source = await Bun.file(join(ROOT, VISORKIT, 'Sources/VisorKit', path)).text();
    let outer = '';

    for (const line of source.split('\n')) {
      const top = line.match(/^(?:public |)(?:struct|enum|class|extension) (\w+)/)?.[1];
      const open = line.match(/^( *)(?:public |)enum (\w+):[^{]*\bOpenEnum\b/);

      if (top) outer = top;

      if (open?.[2]) names.push(open[1] ? `${outer}.${open[2]}` : open[2]);
    }
  }

  return names;
};

test('every open enum the iPhone app reads has a contract line and reads a value it does not know', async () => {
  const names = await openEnums();

  const tests = await Promise.all(
    ['ContractTests.swift', 'JSON/WireValueTests.swift'].map((path) =>
      Bun.file(join(ROOT, VISORKIT, 'Tests/VisorKitTests', path)).text(),
    ),
  );

  expect(names.length).toBeGreaterThan(0);

  for (const name of names) {
    const named = new RegExp(String.raw`(?<![\w.])${name.replace('.', String.raw`\.`)}(?!\w)`);

    for (const source of tests) expect(named.test(source), name).toBe(true);
  }
});

test("a Debug Mac app runs this checkout's backend CLI", async () => {
  const { checkoutCli } = JSON.parse(iosContract()).localBackend;

  expect(await Bun.file(join(ROOT, checkoutCli)).exists()).toBe(true);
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

test.each(FONT_FILES)("the Apple apps' %s is the design system's", async (file) => {
  const shipped = await Bun.file(join(ROOT, FONTS, file)).bytes();

  expect(await Bun.file(join(ROOT, IOS_FONTS, file)).bytes()).toEqual(shipped);
});

import { expect, test } from 'bun:test';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { keepEnglishLocales, keepEnglishPaks } from './cef-locales';

const temporary = temporaryDirectories('visor-cef-');

const framework = async (locales: string[]) => {
  const root = await temporary();
  const resources = join(root, 'Resources');

  await mkdir(resources);
  await Bun.write(join(resources, 'Info.plist'), 'plist');
  await Bun.write(join(resources, 'icudtl.dat'), 'icu');

  for (const locale of locales) await Bun.write(join(resources, locale, 'locale.pak'), locale);

  return root;
};

test('keeps English and its gendered forms and every other resource', async () => {
  const root = await framework([
    'en.lproj',
    'en_FEMININE.lproj',
    'en_GB.lproj',
    'fr.lproj',
    'fr_MASCULINE.lproj',
    'zh_CN.lproj',
  ]);

  await keepEnglishLocales(root);

  expect((await readdir(join(root, 'Resources'))).sort()).toEqual([
    'Info.plist',
    'en.lproj',
    'en_FEMININE.lproj',
    'icudtl.dat',
  ]);
  expect(await Bun.file(join(root, 'Resources/en.lproj/locale.pak')).text()).toBe('en.lproj');
});

test('refuses a framework without English, which Chromium falls back to', async () => {
  const root = await framework(['fr.lproj']);

  await expect(keepEnglishLocales(root)).rejects.toThrow('no English');
  expect(await readdir(join(root, 'Resources'))).toContain('fr.lproj');
});

const linuxLocales = async (paks: string[]) => {
  const root = await temporary();

  for (const pak of paks) await Bun.write(join(root, pak), pak);

  return root;
};

test('keeps only US English of the Linux locales', async () => {
  const locales = await linuxLocales(['de.pak', 'en-GB.pak', 'en-US.pak', 'fr.pak', 'zh-CN.pak']);

  await keepEnglishPaks(locales);

  expect(await readdir(locales)).toEqual(['en-US.pak']);
  expect(await Bun.file(join(locales, 'en-US.pak')).text()).toBe('en-US.pak');
});

test('refuses Linux locales without US English', async () => {
  const locales = await linuxLocales(['de.pak', 'en-GB.pak']);

  await expect(keepEnglishPaks(locales)).rejects.toThrow('no US English');
  expect((await readdir(locales)).sort()).toEqual(['de.pak', 'en-GB.pak']);
});

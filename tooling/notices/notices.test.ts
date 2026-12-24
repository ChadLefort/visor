import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readLicense } from './licenses';
import { createInstall } from './packages';

let root: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'visor-notices-')));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const writePackage = (
  name: string,
  data: Record<string, unknown>,
  files: Record<string, string>,
) => {
  const directory = join(root, 'node_modules', name);

  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', ...data }),
  );

  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(directory, file, '..'), { recursive: true });
    writeFileSync(join(directory, file), text);
  }

  return { name, version: '1.0.0', folder: `node_modules/${name}`, whole: false };
};

const read = (item: ReturnType<typeof writePackage>) => readLicense(root, item, () => undefined);

it('reads the licence, its holder and the notices of the projects a package vendors', () => {
  const licensed = read(
    writePackage(
      'kept',
      { license: 'apache-2.0' },
      {
        LICENSE:
          'Apache License\n\nCopyright 2024 Someone\nCopyright [yyyy] [name of copyright owner]',
        'vendor/inner/NOTICE': 'Inner, by Someone Else',
      },
    ),
  );

  expect(licensed).toMatchObject({
    license: 'Apache-2.0',
    chosen: 'Apache-2.0',
    copyright: ['Copyright 2024 Someone'],
    notices: [{ file: 'vendor/inner/NOTICE', text: 'Inner, by Someone Else' }],
    flags: [],
  });
});

it('takes the permissive side of a choice, and says so', () => {
  const licensed = read(
    writePackage('either', { license: '(GPL-2.0 OR MIT)' }, { LICENSE: 'MIT' }),
  );

  expect(licensed.chosen).toBe('MIT');
  expect(licensed.flags.map(({ kind }) => kind)).toEqual(['dual']);
});

it('flags copyleft, a missing licence and a licence without its text', () => {
  const kinds = (item: ReturnType<typeof writePackage>) => read(item).flags.map(({ kind }) => kind);

  expect(
    kinds(writePackage('linked', { license: 'MIT AND LGPL-2.1-or-later' }, { LICENSE: 'MIT' })),
  ).toEqual(['copyleft']);
  expect(kinds(writePackage('nameless', {}, {}))).toEqual(['no-licence']);
  expect(kinds(writePackage('bare', { license: 'MIT', author: 'Someone <a@b.c>' }, {}))).toEqual([
    'no-text',
  ]);
});

it("lists another platform's build with its own version, and the licence of its own kind of build", () => {
  const { platform, arch } = process;
  const elsewhere = platform === 'darwin' ? 'linux' : 'darwin';

  const optional = [platform, elsewhere].flatMap((os) => [
    `@img/sharp-${os}-${arch}`,
    `@img/sharp-libvips-${os}-${arch}`,
  ]);

  writePackage(
    'sharp',
    {
      optionalDependencies: Object.fromEntries(optional.map((name) => [name, '1.0.0'])),
    },
    {},
  );

  for (const name of optional.slice(0, 2)) writePackage(name, {}, {});

  const locked = (name: string, version: string, os: string) => [
    `${name}@${version}`,
    '',
    { os, cpu: arch },
  ];

  writeFileSync(
    join(root, 'bun.lock'),
    JSON.stringify({
      packages: {
        ...Object.fromEntries(
          optional.map((name, index) => [
            name,
            locked(name, index < 2 ? '1.0.0' : '0.9.0', index < 2 ? platform : elsewhere),
          ]),
        ),
        [`sharp/${optional[3]}`]: locked(optional[3] ?? '', '1.0.0', elsewhere),
      },
    }),
  );

  const builds = createInstall(root).platformBuilds('node_modules/sharp', [
    { os: elsewhere, cpu: arch },
  ]);

  expect(builds.map(({ name, version, folder }) => ({ name, version, folder }))).toEqual([
    { name: optional[2], version: '0.9.0', folder: `node_modules/${optional[0]}` },
    { name: optional[3], version: '1.0.0', folder: `node_modules/${optional[1]}` },
  ]);
});

it('uses the text the repository keeps for a package that ships none', () => {
  const item = writePackage('@earendil-works/pi-ai', { license: 'MIT' }, {});
  const kept = { file: 'Pi-MIT.txt', text: 'MIT License\n\nCopyright (c) 2025 Mario Zechner' };

  expect(readLicense(root, item, () => kept)).toMatchObject({
    texts: [kept],
    copyright: ['Copyright (c) 2025 Mario Zechner'],
    flags: [],
  });
});

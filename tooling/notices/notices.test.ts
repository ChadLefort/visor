import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readLicense } from './licenses';
import { staleNotices } from './notices';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'visor-notices-'));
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

it('keeps every committed notices file what bun run notices writes', async () => {
  expect(await staleNotices()).toEqual([]);
}, 30_000);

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

it('uses the text the repository keeps for a package that ships none', () => {
  const item = writePackage('@earendil-works/pi-ai', { license: 'MIT' }, {});
  const kept = { file: 'Pi-MIT.txt', text: 'MIT License\n\nCopyright (c) 2025 Mario Zechner' };

  expect(readLicense(root, item, () => kept)).toMatchObject({
    texts: [kept],
    copyright: ['Copyright (c) 2025 Mario Zechner'],
    flags: [],
  });
});

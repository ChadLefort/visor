import { afterEach, beforeEach, expect, it, mock, spyOn } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readOwnedJson } from './owned-json.node';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'owned-json-'));
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

const read = (path: string) => readOwnedJson(path, 'Fixture file is unavailable.');

it('reads only bounded owned regular JSON files, never through a link', () => {
  const path = join(dir, 'auth.json');

  expect(read(path)).toBeUndefined();

  const content = JSON.stringify({ anthropic: { type: 'oauth', access: 'fixture-access' } });

  writeFileSync(path, content, { mode: 0o400 });
  expect(read(path)).toEqual(JSON.parse(content));
  expect(readFileSync(path, 'utf8')).toBe(content);

  const link = join(dir, 'link');

  symlinkSync(path, link);
  expect(() => read(link)).toThrow('unavailable');
  expect(() => read('/dev/null')).toThrow('unavailable');
  expect(() => read(dir)).toThrow('unavailable');
  chmodSync(path, 0o600);
  writeFileSync(path, ' '.repeat(262_145));
  expect(() => read(path)).toThrow('unavailable');
  writeFileSync(path, '{');
  expect(() => read(path)).toThrow('unavailable');
});

it('refuses a file another user owns', () => {
  const path = join(dir, 'auth.json');

  writeFileSync(path, '{}');
  spyOn(process, 'getuid').mockReturnValue(Number(process.getuid?.()) + 1);
  expect(() => read(path)).toThrow('unavailable');
});

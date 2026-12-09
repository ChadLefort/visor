import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readJsonFile } from './json';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'usage-machine-file-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it('reads a login file as an object, null without one, and refuses any other JSON', () => {
  const path = join(dir, 'auth.json');

  expect(readJsonFile(path)).toBeNull();

  writeFileSync(path, '{"anthropic":{}}', { mode: 0o600 });
  expect(readJsonFile(path)).toEqual({ anthropic: {} });

  writeFileSync(path, '[]');
  expect(() => readJsonFile(path)).toThrow('unavailable');
});

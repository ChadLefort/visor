import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readPackageJson } from './package-json';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const directory = (manifest?: string) => {
  const directory = mkdtempSync(join(tmpdir(), 'visor-package-json-'));

  directories.push(directory);

  if (manifest !== undefined) writeFileSync(join(directory, 'package.json'), manifest);

  return directory;
};

test('reads the fields visor uses and keeps the rest', () => {
  const manifest = {
    name: '@bookshop/root',
    packageManager: 'bun@1.3.0',
    engines: { node: '>=22' },
    scripts: { dev: 'vite' },
    private: true,
  };

  expect(readPackageJson(directory(JSON.stringify(manifest)))).toEqual(manifest);
});

test('a missing, malformed or misshapen package.json reads as none', () => {
  expect(readPackageJson(directory())).toBeNull();
  expect(readPackageJson(directory('{\n<<<<<<< HEAD'))).toBeNull();
  expect(readPackageJson(directory('[]'))).toBeNull();
  expect(readPackageJson(directory(JSON.stringify({ scripts: { dev: 1 } })))).toBeNull();
});

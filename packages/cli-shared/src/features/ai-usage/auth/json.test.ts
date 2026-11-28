import { afterEach, beforeEach, expect, it, type Mock, mock } from 'bun:test';

import { restoreEnv } from '@visor/cli-shared/env.fixture';

const originalEnv = { ...process.env };

const actualFs = { ...(await import('node:fs')) };
const actualOs = { ...(await import('node:os')) };

await mock.module('node:fs', async () => {
  const fs = actualFs;

  return { ...fs, fstatSync: mock(fs.fstatSync) };
});
await mock.module('node:os', async () => {
  const os = actualOs;

  // The folder each test makes below, never the owner's home.
  return { ...os, homedir: () => home };
});

const fs = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { readJsonFile } = await import('./json');

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(join(tmpdir(), 'usage-machine-file-'));
  process.env['HOME'] = home;
});

afterEach(() => {
  mock.restore();
  restoreEnv(originalEnv);
  fs.rmSync(home, { recursive: true, force: true });
});

it('reads only bounded owned regular JSON files, never through a link', () => {
  const path = join(home, 'auth.json');

  expect(readJsonFile(path)).toBeNull();

  const content = JSON.stringify({ anthropic: { type: 'oauth', access: 'fixture-access' } });

  fs.writeFileSync(path, content, { mode: 0o400 });
  expect(readJsonFile(path)).toEqual(JSON.parse(content));
  expect(fs.readFileSync(path, 'utf8')).toBe(content);

  const link = join(home, 'link');

  fs.symlinkSync(path, link);
  expect(() => readJsonFile(link)).toThrow('unavailable');
  expect(() => readJsonFile('/dev/null')).toThrow('unavailable');
  expect(() => readJsonFile(home)).toThrow('unavailable');
  fs.chmodSync(path, 0o600);
  fs.writeFileSync(path, ' '.repeat(262145));
  expect(() => readJsonFile(path)).toThrow('unavailable');
  fs.writeFileSync(path, '[]');
  expect(() => readJsonFile(path)).toThrow('unavailable');
  fs.writeFileSync(path, '{');
  expect(() => readJsonFile(path)).toThrow('unavailable');
});

it('rejects credentials not owned by the process after opening the file', () => {
  const path = join(home, 'auth.json');

  fs.writeFileSync(path, '{}');

  const stat = fs.statSync(path);

  (fs.fstatSync as Mock<typeof fs.fstatSync>).mockReturnValueOnce(
    Object.assign(stat, { uid: stat.uid + 1 }),
  );
  expect(() => readJsonFile(path)).toThrow('unavailable');
});

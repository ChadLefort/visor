import { afterEach, beforeEach, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const entry = resolve(import.meta.dirname, '../index.ts');

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'visor-licenses-'));
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

it('prints the third-party notices it carries', () => {
  const result = spawnSync(process.execPath, ['--no-env-file', entry, 'licenses'], {
    cwd: home,
    env: { HOME: home, PATH: home, XDG_CONFIG_HOME: home, TZ: 'UTC' },
    encoding: 'utf8',
    timeout: 8000,
    maxBuffer: 1 << 20,
  });

  expect(result.status).toBe(0);
  expect(result.stdout).toBe(
    readFileSync(resolve(import.meta.dirname, 'THIRD-PARTY-NOTICES.md'), 'utf8'),
  );
});

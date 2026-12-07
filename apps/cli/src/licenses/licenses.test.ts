import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const entry = resolve(import.meta.dirname, '../index.ts');

let home: string;
let child: Bun.Subprocess | undefined;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'visor-licenses-'));
});

afterEach(() => {
  child?.kill();
  rmSync(home, { recursive: true, force: true });
});

it('prints the third-party notices it carries', async () => {
  const licenses = Bun.spawn([process.execPath, '--no-env-file', entry, 'licenses'], {
    cwd: home,
    env: { HOME: home, PATH: home, XDG_CONFIG_HOME: home, TZ: 'UTC' },
    stdout: 'pipe',
  });

  child = licenses;

  const [stdout, status] = await Promise.all([
    new Response(licenses.stdout).text(),
    licenses.exited,
  ]);

  expect(status).toBe(0);
  expect(stdout).toBe(readFileSync(resolve(import.meta.dirname, 'THIRD-PARTY-NOTICES.md'), 'utf8'));
});

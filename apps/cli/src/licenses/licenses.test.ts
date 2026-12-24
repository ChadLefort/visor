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

it('prints all the third-party notices it carries, also to a slow reader', async () => {
  const slowly =
    'set -o pipefail; "$0" --no-env-file "$1" licenses | { /bin/sleep 0.5; /bin/cat; }';

  const licenses = Bun.spawn(['/bin/bash', '-c', slowly, process.execPath, entry], {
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

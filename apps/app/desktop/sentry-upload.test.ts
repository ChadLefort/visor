import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { removeSourceMaps, uploadSourceMaps } from './sentry-upload';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

// A stand-in `sentry` that logs each call with the project it was pointed at, and signs in or not.
const fakeCli = async (signedIn: boolean, failing?: string) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-sentry-'));

  folders.push(folder);

  const log = join(folder, 'calls.log');
  const script = join(folder, 'sentry');

  await writeFile(
    script,
    `#!/bin/sh
echo "$SENTRY_ORG/$SENTRY_PROJECT $*" >> '${log}'
[ "$1 $2" = "auth status" ] && exit ${signedIn ? 0 : 1}
[ "$1 $2" = "${failing ?? 'none'}" ] && { echo "server said no" >&2; exit 1; }
exit 0
`,
  );
  await chmod(script, 0o755);

  return {
    env: { PATH: folder },
    calls: async () =>
      (
        await Bun.file(log)
          .text()
          .catch(() => '')
      )
        .trim()
        .split('\n')
        .filter(Boolean),
  };
};

const said = () => {
  const lines: string[] = [];

  return { lines, say: (line: string) => void lines.push(line) };
};

test('a signed-in CLI gets maps for the web project, injected and then uploaded for the release', async () => {
  const cli = await fakeCli(true);
  const { lines, say } = said();

  expect(
    await uploadSourceMaps('/out/client', 'visor@0.1.0 (abc1234)', { env: cli.env, say }),
  ).toBe(true);
  expect(await cli.calls()).toEqual([
    'chad-lefort/visor-web auth status',
    'chad-lefort/visor-web sourcemap inject /out/client',
    'chad-lefort/visor-web sourcemap upload --release visor@0.1.0 (abc1234) /out/client',
  ]);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('visor@0.1.0 (abc1234)');
});

test('without the CLI, or signed in to it, one line says so and nothing fails', async () => {
  const none = said();

  expect(
    await uploadSourceMaps('/out', 'visor@1', { env: { PATH: '/nonexistent' }, say: none.say }),
  ).toBe(false);
  expect(none.lines).toHaveLength(1);

  const cli = await fakeCli(false);
  const out = said();

  expect(await uploadSourceMaps('/out', 'visor@1', { env: cli.env, say: out.say })).toBe(false);
  expect(out.lines).toHaveLength(1);
  expect(out.lines[0]).toContain('sentry auth login');
  expect(await cli.calls()).toEqual(['chad-lefort/visor-web auth status']);
});

test('an upload Sentry refuses says so once and returns, rather than failing the build', async () => {
  const cli = await fakeCli(true, 'sourcemap upload');
  const { lines, say } = said();

  expect(await uploadSourceMaps('/out', 'visor@1', { env: cli.env, say })).toBe(false);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toContain('server said no');
});

test('every source map goes, wherever it is, and the scripts stay', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-maps-'));

  folders.push(folder);
  await mkdir(join(folder, 'assets/deep'), { recursive: true });

  for (const name of [
    'index.js',
    'index.js.map',
    'assets/a.js',
    'assets/a.js.map',
    'assets/deep/b.css.map',
  ])
    await writeFile(join(folder, name), 'x');

  await removeSourceMaps(folder);

  expect(
    (await readdir(folder, { recursive: true })).filter((name) => name.endsWith('.js')).sort(),
  ).toEqual(['assets/a.js', 'index.js']);
  expect(
    (await readdir(folder, { recursive: true })).filter((name) => name.endsWith('.map')),
  ).toEqual([]);
});

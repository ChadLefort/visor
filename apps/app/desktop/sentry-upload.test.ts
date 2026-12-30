import { expect, test } from 'bun:test';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { fakeSentryCli } from './sentry-cli.fixture';
import { removeSourceMaps, uploadSourceMaps } from './sentry-upload';

const temporary = temporaryDirectories('visor-sentry-');

const fakeCli = async (signedIn: boolean, failing?: string) =>
  fakeSentryCli(await temporary(), signedIn, failing);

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
  const directory = await temporary();

  await mkdir(join(directory, 'assets/deep'), { recursive: true });

  for (const name of [
    'index.js',
    'index.js.map',
    'assets/a.js',
    'assets/a.js.map',
    'assets/deep/b.css.map',
  ]) {
    await writeFile(join(directory, name), 'x');
  }

  await removeSourceMaps(directory);

  expect(
    (await readdir(directory, { recursive: true })).filter((name) => name.endsWith('.js')).sort(),
  ).toEqual(['assets/a.js', 'index.js']);
  expect(
    (await readdir(directory, { recursive: true })).filter((name) => name.endsWith('.map')),
  ).toEqual([]);
});

import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fakeSentryCli } from '@visor/app/desktop/sentry-cli.fixture';

import { uploadDsyms } from './ios-dsyms-upload';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const fakeCli = async (signedIn: boolean) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-sentry-'));

  directories.push(directory);

  return { folder: directory, ...(await fakeSentryCli(directory, signedIn)) };
};

test.each(['visor-ios', 'visor-mac'] as const)(
  "a signed-in CLI gets an app's dSYMs for its own project, %s",
  async (project) => {
    const cli = await fakeCli(true);
    const lines: string[] = [];
    const say = (line: string) => void lines.push(line);

    expect(await uploadDsyms(cli.folder, project, cli.env, say)).toBe(true);
    expect(await cli.calls()).toEqual([
      `chad-lefort/${project} auth status`,
      `chad-lefort/${project} debug-files upload --type dsym ${cli.folder}`,
    ]);
    expect(lines).toHaveLength(1);
  },
);

test('without the CLI, signed in to it, or the directory, one line says so and nothing fails', async () => {
  const lines: string[] = [];
  const say = (line: string) => void lines.push(line);
  const cli = await fakeCli(false);
  const missing = join(cli.folder, 'missing');

  expect(await uploadDsyms(cli.folder, 'visor-ios', { PATH: '/nonexistent' }, say)).toBe(false);
  expect(await uploadDsyms(cli.folder, 'visor-ios', cli.env, say)).toBe(false);
  expect(await uploadDsyms(missing, 'visor-ios', cli.env, say)).toBe(false);
  expect(await cli.calls()).toEqual(['chad-lefort/visor-ios auth status']);
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain('sentry auth login');
  expect(lines[2]).toContain(missing);
});

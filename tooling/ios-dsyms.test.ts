import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { uploadDsyms } from './ios-dsyms';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

// A stand-in `sentry` that logs each call with the project it was pointed at.
const fakeCli = async (signedIn: boolean) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-sentry-'));

  folders.push(folder);

  const log = join(folder, 'calls.log');

  await writeFile(
    join(folder, 'sentry'),
    `#!/bin/sh\necho "$SENTRY_ORG/$SENTRY_PROJECT $*" >> '${log}'\n[ "$1 $2" = "auth status" ] && exit ${signedIn ? 0 : 1}\nexit 0\n`,
  );
  await chmod(join(folder, 'sentry'), 0o755);

  return {
    env: { PATH: folder },
    folder,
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

test('a signed-in CLI gets the dSYMs for the iOS project', async () => {
  const cli = await fakeCli(true);
  const lines: string[] = [];

  expect(await uploadDsyms(cli.folder, cli.env, (line) => void lines.push(line))).toBe(true);
  expect(await cli.calls()).toEqual([
    'chad-lefort/visor-ios auth status',
    `chad-lefort/visor-ios debug-files upload --type dsym ${cli.folder}`,
  ]);
  expect(lines).toHaveLength(1);
});

test('without the CLI, signed in to it, or the folder, one line says so and nothing fails', async () => {
  const lines: string[] = [];
  const say = (line: string) => void lines.push(line);
  const cli = await fakeCli(false);
  const missing = join(cli.folder, 'missing');

  expect(await uploadDsyms(cli.folder, { PATH: '/nonexistent' }, say)).toBe(false);
  expect(await uploadDsyms(cli.folder, cli.env, say)).toBe(false);
  expect(await uploadDsyms(missing, cli.env, say)).toBe(false);
  expect(await cli.calls()).toEqual(['chad-lefort/visor-ios auth status']);
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain('sentry auth login');
  expect(lines[2]).toContain(missing);
});

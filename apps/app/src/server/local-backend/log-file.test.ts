import { afterEach, expect, test } from 'bun:test';
import { closeSync, constants, openSync, readFileSync, writeSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { rotateBackendLog } from './log-file';

const roots: string[] = [];
const fds: number[] = [];

afterEach(async () => {
  for (const fd of fds.splice(0)) closeSync(fd);

  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

// The daemon's output, opened for appending as the desktop app, launchd and systemd open it.
const daemonOutput = async (name = 'backend.log') => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-log-')));

  const fd = openSync(
    join(root, name),
    constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND,
  );

  roots.push(root);
  fds.push(fd);

  return { root, fd };
};

test('moves a full log to backend.log.1 and keeps appending to an empty one', async () => {
  const { root, fd } = await daemonOutput();

  writeSync(fd, 'first line\nsecond line\n');

  expect(rotateBackendLog(root, { fd, limit: 10 })).toBe(true);
  expect(await readFile(join(root, 'backend.log.1'), 'utf8')).toBe('first line\nsecond line\n');
  expect((await stat(join(root, 'backend.log.1'))).mode & 0o777).toBe(0o600);

  writeSync(fd, 'after\n');

  expect(await readFile(join(root, 'backend.log'), 'utf8')).toBe('after\n');
});

test('keeps every line this process writes while it rotates', async () => {
  const { root, fd } = await daemonOutput();
  let count = 0;
  let writing = true;

  writeSync(fd, `${'x'.repeat(4 * 1024 * 1024)}\n`);

  const writer = (async () => {
    while (writing) {
      writeSync(fd, `line ${count++}\n`);
      await new Promise((done) => setImmediate(done));
    }
  })();

  // Lines go out on both sides of the rotation.
  await eventually(() => count >= 3, { message: 'The writer never started.' });
  expect(rotateBackendLog(root, { fd, limit: 1024 })).toBe(true);

  const rotatedAt = count;

  await eventually(() => count >= rotatedAt + 3, { message: 'The writer stopped at rotation.' });
  writing = false;
  await writer;

  const kept = new Set(
    [join(root, 'backend.log.1'), join(root, 'backend.log')].flatMap((path) =>
      readFileSync(path, 'utf8').split('\n'),
    ),
  );

  for (let line = 0; line < count; line++) expect(kept.has(`line ${line}`)).toBe(true);
});

test('leaves a log under the limit alone', async () => {
  const { root, fd } = await daemonOutput();

  writeSync(fd, 'short\n');

  expect(rotateBackendLog(root, { fd, limit: 1024 })).toBe(false);
  expect(await readFile(join(root, 'backend.log'), 'utf8')).toBe('short\n');
});

test('leaves backend.log alone when the output goes somewhere else', async () => {
  const { root, fd } = await daemonOutput('journal');

  await writeFile(join(root, 'backend.log'), 'someone else wrote this\n');

  expect(rotateBackendLog(root, { fd, limit: 1 })).toBe(false);
  expect(await readFile(join(root, 'backend.log'), 'utf8')).toBe('someone else wrote this\n');
  expect(await Bun.file(join(root, 'backend.log.1')).exists()).toBe(false);
});

test('does nothing without a log file', async () => {
  const { root, fd } = await daemonOutput('journal');

  expect(rotateBackendLog(root, { fd, limit: 1 })).toBe(false);
});

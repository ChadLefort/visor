import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { systemdUnit } from '../setup-service';
import { temporaryDirectory } from './profile.fixture';
import { visorControl } from './visor';
import type { Run } from './visor';

const fakeRun = (answers: Record<string, number[]>, stdout = '') => {
  const ran: string[] = [];

  const run: Run = async (command) => {
    const key = command.slice(0, 2).join(' ');

    ran.push(command.join(' '));

    return { exitCode: answers[key]?.shift() ?? 0, stdout };
  };

  return { ran, run };
};

const answers =
  (...values: boolean[]) =>
  async () =>
    values.shift() ?? false;

const options = { home: '/nowhere', checkout: '/checkout', tick: async () => {}, say: () => {} };

test('on a Mac it quits the app, then asks the backend to stop, and opens the app again', async () => {
  const { ran, run } = fakeRun({ '/usr/bin/pgrep -f': [0, 1] });

  const visor = visorControl({
    ...options,
    platform: 'darwin',
    run,
    listening: answers(true, false),
  });

  const stopped = await visor.stop();

  expect(stopped).toEqual({ app: true, service: false, backend: true });
  expect(ran.map((line) => line.split(' ')[0])).toEqual([
    '/usr/bin/pgrep',
    '/usr/bin/osascript',
    '/usr/bin/pgrep',
    process.execPath,
  ]);
  expect(ran[0]).toContain('/Applications/Visor.app/Contents/MacOS/VisorMac$');
  expect(ran.at(-1)).toEndWith('run backend:stop');

  await visor.start(stopped);

  expect(ran.at(-1)).toBe('/usr/bin/open /Applications/Visor.app');
});

test('on Linux it stops the service and starts only that again', async () => {
  const { ran, run } = fakeRun({});
  const visor = visorControl({ ...options, platform: 'linux', run, listening: answers(false) });
  const stopped = await visor.stop();

  expect(stopped).toEqual({ app: false, service: true, backend: false });
  expect(ran).toEqual(['systemctl --user is-active --quiet visor', 'systemctl --user stop visor']);

  await visor.start(stopped);

  expect(ran.at(-1)).toBe('systemctl --user start visor');
});

test('gives up, without killing anything, when the backend keeps running', async () => {
  const { ran, run } = fakeRun({ 'systemctl --user': [3] });
  const visor = visorControl({ ...options, platform: 'linux', run, listening: async () => true });

  await expect(visor.stop()).rejects.toThrow('still running');
  expect(ran.filter((line) => line.endsWith('backend:stop'))).toHaveLength(1);
});

test('starts the service again when the backend then refuses to stop', async () => {
  const { ran, run } = fakeRun({});
  const visor = visorControl({ ...options, platform: 'linux', run, listening: async () => true });

  await expect(visor.stop()).rejects.toThrow('still running');
  expect(ran.at(-1)).toBe('systemctl --user start visor');
});

test("on Linux the build is the commit of the service's checkout", async () => {
  await using home = await temporaryDirectory();

  await mkdir(join(home.path, '.config/systemd/user'), { recursive: true });
  await writeFile(
    join(home.path, '.config/systemd/user/visor.service'),
    systemdUnit('/srv/visor', undefined, '/usr/bin/bun'),
  );

  const { ran, run } = fakeRun({}, 'abc123def\n');

  const visor = visorControl({
    ...options,
    home: home.path,
    platform: 'linux',
    run,
    listening: answers(),
  });

  expect(await visor.build()).toBe('abc123def');
  expect(ran).toEqual(['git -C /srv/visor rev-parse --short=9 HEAD']);
});

test('on a Mac it opens the app for a backend left running after the window closed', async () => {
  const { ran, run } = fakeRun({
    '/usr/bin/pgrep -f': [1],
    '/usr/bin/open /Applications/Visor.app': [1],
  });

  const lines: string[] = [];

  const visor = visorControl({
    ...options,
    platform: 'darwin',
    run,
    listening: answers(true, false),
    say: (line) => lines.push(line),
  });

  await visor.start(await visor.stop());

  expect(ran.at(-1)).toBe('/usr/bin/open /Applications/Visor.app');
  expect(lines.at(-1)).toContain("Visor isn't running");
});

test("on a Mac the build is the app's commit", async () => {
  await using app = await temporaryDirectory();

  await mkdir(join(app.path, 'Contents/Resources'), { recursive: true });
  await writeFile(
    join(app.path, 'Contents/Resources/build.json'),
    JSON.stringify({ visorBuild: { version: '0.2.0', commit: 'abc123def-dirty' } }),
  );

  const { run } = fakeRun({});

  const visor = visorControl({
    ...options,
    app: app.path,
    platform: 'darwin',
    run,
    listening: answers(),
  });

  expect(await visor.build()).toBe('abc123def-dirty');
});

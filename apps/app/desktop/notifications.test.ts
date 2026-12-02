import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadDesktopNotifications } from './notifications';
import type { NotificationEvent } from './notifications';

const directories: string[] = [];
// The signed notifier helper is a macOS integration; Linux leaves notifications off.
const macTest = test.skipIf(process.platform !== 'darwin');

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const fakeHelper = async (permission = 'granted') => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-notifier-'));
  const path = join(directory, 'notifier');

  directories.push(directory);
  await writeFile(
    path,
    `#!/bin/sh
while IFS= read -r line; do
  echo "$line" >> "${directory}/requests"
  case "$line" in
    *'"request"'*) echo '{"type":"permission","permission":"${permission}"}'; echo '{"type":"click","id":"DEMO-1"}'; echo '{"type":"dismissed","id":"DEMO-2"}' ;;
    *'"status"'*) echo '{"type":"status","permission":"granted"}' ;;
  esac
done
`,
  );
  await chmod(path, 0o755);

  return { path, requests: () => readFile(join(directory, 'requests'), 'utf8') };
};

macTest(
  'asks the helper for permission, sends notifications and reports clicks and swipes',
  async () => {
    const helper = await fakeHelper();
    const clicks: NotificationEvent[] = [];

    // A stand-in for opening System Settings, which a denied answer would otherwise do for real.
    const notifications = loadDesktopNotifications(
      (event) => clicks.push(event),
      helper.path,
      async () => {},
    );

    expect(await notifications?.requestPermission()).toBe('granted');

    notifications?.notify({ id: 'DEMO-1', title: 'DEMO-1 · Blocked', body: 'Open Visor.' });
    notifications?.dismiss('DEMO-1');
    expect(await notifications?.permission()).toBe('granted');
    notifications?.stop();

    expect(clicks).toEqual([
      { type: 'click', id: 'DEMO-1' },
      { type: 'dismissed', id: 'DEMO-2' },
    ]);
    expect(
      (await helper.requests())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
    ).toEqual([
      { type: 'request' },
      { type: 'notify', id: 'DEMO-1', title: 'DEMO-1 · Blocked', body: 'Open Visor.' },
      { type: 'dismiss', id: 'DEMO-1' },
      { type: 'status' },
    ]);
  },
);

macTest.each(['denied', 'granted', 'unavailable'])(
  'opens settings only for an explicitly denied request (%s)',
  async (permission) => {
    const helper = await fakeHelper(permission);
    let opened = 0;

    const notifications = loadDesktopNotifications(
      () => {},
      helper.path,
      async () => {
        opened += 1;
      },
    );

    try {
      expect(opened).toBe(0);
      expect(await notifications?.requestPermission()).toBe(permission);
      expect(opened).toBe(permission === 'denied' ? 1 : 0);
    } finally {
      notifications?.stop();
    }
  },
);

macTest('reads notification approval without requesting access or opening settings', async () => {
  const helper = await fakeHelper('denied');
  let opened = 0;

  const notifications = loadDesktopNotifications(
    () => {},
    helper.path,
    async () => {
      opened += 1;
    },
  );

  try {
    expect(await notifications?.permission()).toBe('granted');
    expect(opened).toBe(0);
    expect((await helper.requests()).trim()).toBe('{"type":"status"}');

    const [requested, status] = await Promise.all([
      notifications?.requestPermission(),
      notifications?.permission(),
    ]);

    expect(requested).toBe('denied');
    expect(status).toBe('granted');
    expect(opened).toBe(1);
  } finally {
    notifications?.stop();
  }
});

test('turns notifications off without the helper', () => {
  expect(loadDesktopNotifications(() => {}, join(tmpdir(), 'missing-notifier'))).toBeUndefined();
});

macTest(
  "answers right away once the helper is gone, without waiting for an answer it can't give",
  async () => {
    const helper = await fakeHelper();

    const notifications = loadDesktopNotifications(
      () => {},
      helper.path,
      async () => {},
    );

    expect(await notifications?.requestPermission()).toBe('granted');

    notifications?.stop();

    while ((await notifications?.permission()) !== 'unavailable') {
      // A final queued answer can arrive before stdout closes.
    }

    await Promise.resolve();

    const started = Date.now();

    expect(await notifications?.requestPermission()).toBe('unavailable');
    expect(Date.now() - started).toBeLessThan(1000);
  },
);

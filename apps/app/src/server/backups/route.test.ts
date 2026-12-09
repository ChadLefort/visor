import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import { exists } from '@visor/shared/profile/profile-files.node';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { createBackendRestart } from '~/server/local-backend/restart';
import type { BackendRestart } from '~/server/local-backend/restart';

import { createBackup } from './backups';
import { pretendPlace, put, temporaryHome } from './backups.fixture';
import { createBackupRoutes } from './route';
import { createBackupService } from './service';
import { readPending, readSettings, writePending, writeState } from './state';

afterEach(() => {
  setSystemTime();
});

const countingRestart = (available = true) => {
  const restarts: string[] = [];

  const restart = createBackendRestart({
    available: () => available,
    close: async () => {},
    replace: () => {},
    schedule: () => restarts.push('restart'),
  });

  return { restart, restarts };
};

const backupsApi = (home: string, restart: BackendRestart, profile = '.config/visor') => {
  const app = new Hono<ApiEnv>().onError(failure).route(
    '/api',
    createBackupRoutes(
      createBackupService({
        home,
        profile: join(home, profile),
        restart,
        build: () => '0.2.0 (bbbbbbb)',
      }),
    ),
  );

  return (path: string, method = 'GET', body?: unknown) =>
    app.request(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
};

const withBackup = async (home: string) => {
  await put(join(home, '.config/visor/config.json'), '{}');

  return (await createBackup(pretendPlace(home), 'manual')).name;
};

test('a backend that cannot restart, or another profile, lists nothing and refuses changes', async () => {
  await using home = await temporaryHome();

  for (const [restart, profile] of [
    [countingRestart(false).restart, undefined],
    [countingRestart().restart, 'elsewhere'],
  ] as const) {
    const send = backupsApi(home.path, restart, profile);
    const bootId = restart.status().bootId;

    expect(await (await send('/backups')).json()).toMatchObject({
      available: false,
      backups: [],
    });
    expect((await send('/backups', 'POST', { bootId })).status).toBe(503);
    expect((await send('/backups/settings', 'PUT', { beforeUpdates: false, keep: 2 })).status).toBe(
      503,
    );
  }

  expect(readPending(home.path, new Date())).toBeUndefined();
});

test('back up now leaves a note and restarts once; a second request waits its turn', async () => {
  await using home = await temporaryHome();

  const name = await withBackup(home.path);
  const { restart, restarts } = countingRestart();
  const send = backupsApi(home.path, restart);
  const bootId = restart.status().bootId;

  expect(await (await send('/backups')).json()).toMatchObject({
    available: true,
    build: '0.2.0 (bbbbbbb)',
    bootId,
    backups: [{ name, made: 'manual', size: expect.any(Number) }],
  });

  // A page from an earlier start can't restart this one.
  expect((await send('/backups', 'POST', { bootId: 'earlier' })).status).toBe(409);
  expect(readPending(home.path, new Date())).toBeUndefined();

  expect((await send('/backups', 'POST', { bootId })).status).toBe(200);
  expect(readPending(home.path, new Date())).toMatchObject({ action: 'backup' });

  const again = await send(`/backups/${name}/restore`, 'POST', { bootId });

  expect(again.status).toBe(409);
  expect(await again.json()).toMatchObject({
    error: expect.stringContaining('already restarting'),
  });
  expect(readPending(home.path, new Date())).toMatchObject({ action: 'backup' });
  expect(restarts).toEqual(['restart']);
});

test('a note from a restart that never came no longer holds new requests back', async () => {
  await using home = await temporaryHome();

  const { restart, restarts } = countingRestart();
  const send = backupsApi(home.path, restart);

  await writePending(home.path, {
    action: 'backup',
    at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
  });

  expect((await send('/backups', 'POST', { bootId: restart.status().bootId })).status).toBe(200);
  expect(restarts).toEqual(['restart']);
});

test('a restart that refuses takes its note back', async () => {
  await using home = await temporaryHome();

  const name = await withBackup(home.path);

  const send = backupsApi(home.path, {
    status: () => ({ bootId: 'boot', available: true, restarting: false }),
    request: () => {
      throw new Error('Restart is unavailable in this build.');
    },
  });

  const response = await send(`/backups/${name}/restore`, 'POST', { bootId: 'boot' });

  expect(response.status).toBe(503);
  expect(readPending(home.path, new Date())).toBeUndefined();
});

test('names, settings and a trial are checked before anything changes', async () => {
  await using home = await temporaryHome();

  const name = await withBackup(home.path);
  const { restart, restarts } = countingRestart();
  const send = backupsApi(home.path, restart);
  const bootId = restart.status().bootId;

  expect((await send('/backups/..%2Felsewhere/restore', 'POST', { bootId })).status).toBe(404);
  expect((await send('/backups/20261101-080000/restore', 'POST', { bootId })).status).toBe(404);
  expect((await send('/backups/20261101-080000', 'DELETE')).status).toBe(404);

  for (const keep of [0, 21, 1.5]) {
    expect((await send('/backups/settings', 'PUT', { beforeUpdates: true, keep })).status).toBe(
      400,
    );
  }

  expect((await send('/backups/settings', 'PUT', { beforeUpdates: false, keep: 5 })).status).toBe(
    200,
  );
  expect(readSettings(home.path)).toEqual({ beforeUpdates: false, keep: 5 });

  await mkdir(join(home.path, '.visor-fresh-user/stash-20261120-080000'), { recursive: true });
  expect((await send('/backups', 'POST', { bootId })).status).toBe(400);
  expect(restarts).toEqual([]);

  expect((await send(`/backups/${name}`, 'DELETE')).status).toBe(200);
  expect(await exists(join(backupsDirectory(home.path), name))).toBe(false);
});

test('a restart that could not drain shows its error and drops the request it was for', async () => {
  await using home = await temporaryHome();

  await withBackup(home.path);
  await writePending(home.path, { action: 'backup', at: new Date().toISOString() });

  const service = createBackupService({
    home: home.path,
    profile: join(home.path, '.config/visor'),
    restart: {
      status: () => ({
        bootId: 'boot',
        available: true,
        restarting: true,
        error: 'Backend could not restart safely. Check its logs before trying again.',
      }),
      request: () => ({ bootId: 'boot', available: true, restarting: true }),
    },
    build: () => undefined,
  });

  expect(await service.view()).toMatchObject({
    error: expect.stringContaining('could not restart'),
  });
  expect(readPending(home.path, new Date())).toBeUndefined();
});

test('the last result shows only while nothing newer happened, and for 3 days', async () => {
  await using home = await temporaryHome();

  const at = (day: number) => new Date(2026, 10, day, 9, 0, 0);

  const viewOn = (day: number) => {
    setSystemTime(at(day));

    return createBackupService({
      home: home.path,
      profile: join(home.path, '.config/visor'),
      restart: countingRestart().restart,
      build: () => undefined,
    }).view();
  };

  const skipped = {
    action: 'backup',
    outcome: 'skipped',
    message: 'Under 1 GB of disk is free.',
  } as const;

  await writeState(home.path, { last: { ...skipped, at: at(20).toISOString() } });

  expect((await viewOn(21)).last).toMatchObject(skipped);
  expect((await viewOn(24)).last).toBeUndefined();

  await put(join(home.path, '.config/visor/config.json'), '{}');
  await createBackup({ ...pretendPlace(home.path), now: () => at(21) }, 'manual');

  expect((await viewOn(21)).last).toBeUndefined();
});

test('a missed pre-upgrade backup warning persists past 3 days and newer backups, only on the shared profile', async () => {
  await using home = await temporaryHome();

  const at = (day: number) => new Date(2026, 10, day, 9, 0, 0);

  const missed = {
    action: 'backup' as const,
    outcome: 'skipped' as const,
    at: at(1).toISOString(),
    message: 'Under 1 GB of disk is free.',
  };

  await writeState(home.path, { last: missed, missedUpgradeBackup: missed });
  await put(join(home.path, '.config/visor/config.json'), '{}');
  await createBackup({ ...pretendPlace(home.path), now: () => at(2) }, 'manual');
  setSystemTime(at(20));

  const shared = await createBackupService({
    home: home.path,
    profile: join(home.path, '.config/visor'),
    restart: countingRestart().restart,
    build: () => undefined,
  }).view();

  expect(shared.last).toBeUndefined();
  expect(shared.missedUpgradeBackup).toEqual(missed);

  const other = await createBackupService({
    home: home.path,
    profile: join(home.path, 'elsewhere'),
    restart: countingRestart().restart,
    build: () => undefined,
  }).view();

  expect(other.missedUpgradeBackup).toBeUndefined();
});

test("an older backup's size is measured once; a new one's comes from its record", async () => {
  await using home = await temporaryHome();

  const name = '20261101-080000';

  const service = createBackupService({
    home: home.path,
    profile: join(home.path, '.config/visor'),
    restart: countingRestart().restart,
    build: () => undefined,
  });

  await put(join(backupsDirectory(home.path), name, '.config/visor/a'), 'a');

  const [first] = (await service.view()).backups;

  await put(join(backupsDirectory(home.path), name, '.config/visor/b'), 'b'.repeat(5000));
  expect((await service.view()).backups[0]?.size).toBe(first?.size);

  const made = await withBackup(home.path);

  expect(
    (await service.view()).backups.find((backup) => backup.name === made)?.size,
  ).toBeGreaterThan(0);
});

import { expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { Hono } from 'hono';

import { type ApiEnv, failure } from '@/lib/http/middleware.server';
import { createBackendRestart } from '@/server/local-backend/restart';

import { createBackup } from './backups';
import { pretendPlace, put, temporaryHome } from './backups.fixture';
import { backupsFolder, exists } from './folders';
import { createBackupRoutes } from './route';
import { createBackupService } from './service';
import { readPending, readSettings } from './state';

// Backups on `home` behind a backend whose restarts are only counted.
const backupsApi = (home: string, available = true) => {
  const restarts: string[] = [];

  const restart = createBackendRestart({
    available: () => available,
    close: async () => {},
    replace: () => {},
    schedule: () => restarts.push('restart'),
  });

  const app = new Hono<ApiEnv>().onError(failure).route(
    '/api',
    createBackupRoutes(
      createBackupService({
        home,
        profile: join(home, '.config/visor'),
        restart,
        build: () => '0.2.0 (bbbbbbb)',
      }),
    ),
  );

  const send = (path: string, method = 'GET', body?: unknown) =>
    app.request(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });

  return { send, restarts, bootId: restart.status().bootId };
};

test('a backend that cannot restart lists nothing and refuses every change', async () => {
  await using home = await temporaryHome();

  const { send, bootId } = backupsApi(home.path, false);
  const view = await (await send('/backups')).json();

  expect(view).toMatchObject({ available: false, backups: [], beforeUpdates: true, keep: 3 });
  expect((await send('/backups', 'POST', { bootId })).status).toBe(503);
  expect((await send('/backups/settings', 'PUT', { beforeUpdates: false, keep: 2 })).status).toBe(
    503,
  );
  expect(readPending(home.path)).toBeUndefined();
});

test('back up now and restore leave a note for the next start and restart once', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');
  const { send, restarts, bootId } = backupsApi(home.path);
  const view = await (await send('/backups')).json();

  expect(view).toMatchObject({
    available: true,
    build: '0.2.0 (bbbbbbb)',
    bootId,
    backups: [{ name, made: 'manual' }],
  });

  // A page from an earlier start can't restart this one.
  expect((await send('/backups', 'POST', { bootId: 'earlier' })).status).toBe(409);
  expect(readPending(home.path)).toBeUndefined();

  expect((await send('/backups', 'POST', { bootId })).status).toBe(200);
  expect(readPending(home.path)).toMatchObject({ action: 'backup' });
  expect(restarts).toEqual(['restart']);

  expect((await send(`/backups/${name}/restore`, 'POST', { bootId })).status).toBe(200);
  expect(readPending(home.path)).toMatchObject({ action: 'restore', name });
  // Already restarting, so it isn't asked twice.
  expect(restarts).toEqual(['restart']);
});

test('names, settings and a trial are checked before anything changes', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');
  const { send, restarts, bootId } = backupsApi(home.path);

  expect((await send('/backups/..%2Felsewhere/restore', 'POST', { bootId })).status).toBe(404);
  expect((await send('/backups/20261101-080000/restore', 'POST', { bootId })).status).toBe(404);
  expect((await send('/backups/20261101-080000', 'DELETE')).status).toBe(404);

  for (const keep of [0, 21, 1.5])
    expect((await send('/backups/settings', 'PUT', { beforeUpdates: true, keep })).status).toBe(
      400,
    );

  expect((await send('/backups/settings', 'PUT', { beforeUpdates: false, keep: 5 })).status).toBe(
    200,
  );
  expect(readSettings(home.path)).toEqual({ beforeUpdates: false, keep: 5 });

  await mkdir(join(home.path, '.visor-fresh-user/stash-20261120-080000'), { recursive: true });
  expect((await send('/backups', 'POST', { bootId })).status).toBe(400);
  expect(restarts).toEqual([]);

  expect((await send(`/backups/${name}`, 'DELETE')).status).toBe(200);
  expect(await exists(join(backupsFolder(home.path), name))).toBe(false);
});

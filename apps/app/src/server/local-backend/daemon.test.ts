import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CURRENT_SQLITE_SCHEMA_VERSION } from '@earendil-works/pi-durable/storage/sqlite';
import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import { hostPlatform } from '@visor/shared/profile/profile-files.node';

import { backupNames, createBackup } from '~/server/backups/backups';
import { readState, writeState } from '~/server/backups/state';

import { readStartupError } from './startup-error';

test('packaged daemon documents arguments without starting a runtime or reading a profile', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-daemon-help-')));

  try {
    const resources = join(root, 'Visor.app/Contents/Resources/app');

    await mkdir(join(resources, 'server'), { recursive: true });

    const build = await Bun.build({
      entrypoints: [fileURLToPath(new URL('./daemon.ts', import.meta.url))],
      target: 'bun',
      outdir: join(resources, 'server'),
      naming: 'shared-backend.js',
    });

    expect(build.success).toBe(true);

    const child = Bun.spawn(
      [process.execPath, '--no-env-file', join(resources, 'server/shared-backend.js'), '--help'],
      { env: { HOME: root, PATH: '/usr/bin:/bin' }, stdout: 'pipe', stderr: 'pipe' },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code).toBe(0);
    expect(error).toBe('');
    expect(out).toContain('Usage: shared-backend');
    expect(out).not.toContain('Usage: backend-cli');
    expect(await Bun.file(join(root, '.config/visor/state.sqlite')).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a daemon that cannot bind reports why and exits non-zero once its runtime ends', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-daemon-bind-')));

  try {
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '--no-install',
        '--preload',
        fileURLToPath(new URL('./daemon.fixture.ts', import.meta.url)),
        fileURLToPath(new URL('./daemon.ts', import.meta.url)),
        DESKTOP_RUNTIME.ownerEnvironmentReady,
        '--resources',
        '/fixture',
      ],
      {
        env: { HOME: home, USERPROFILE: home, TMPDIR: home, PATH: '/usr/bin:/bin' },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code, out + error).toBe(1);
    expect(out + error).toContain('Visor backend could not start or close safely.');
    expect(out + error).toContain('fixture port in use');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a daemon that fails with a handle still open exits instead of staying behind', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-daemon-held-')));

  try {
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '--no-install',
        '--preload',
        fileURLToPath(new URL('./daemon.fixture.ts', import.meta.url)),
        fileURLToPath(new URL('./daemon.ts', import.meta.url)),
        DESKTOP_RUNTIME.ownerEnvironmentReady,
        '--resources',
        '/fixture',
      ],
      {
        env: {
          HOME: home,
          USERPROFILE: home,
          TMPDIR: home,
          PATH: '/usr/bin:/bin',
          VISOR_FIXTURE_HOLD_OPEN: '1',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code, out + error).toBe(1);
    expect(out + error).toContain('Visor backend could not start or close safely.');
    expect(out + error).toContain('fixture port in use');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('a daemon refuses a cleanly closed WAL newer database, names the newest compatible pin and writes startup-error.json', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-daemon-newer-')));

  try {
    const profile = join(home, '.config/visor');
    const database = join(profile, 'state.sqlite');

    await mkdir(profile, { recursive: true, mode: 0o700 });
    await chmod(profile, 0o700);

    const writeVersion = async (version: number) => {
      const db = new Database(database, { strict: true });

      db.run('PRAGMA journal_mode = WAL;');
      db.run(
        'CREATE TABLE IF NOT EXISTS durable_schema (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL) STRICT',
      );
      db.run(
        'INSERT INTO durable_schema (singleton, version) VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET version = excluded.version',
        [version],
      );
      db.run('PRAGMA wal_checkpoint(TRUNCATE);');
      db.close(true);
      await rm(`${database}-wal`, { force: true });
      await rm(`${database}-shm`, { force: true });
      await chmod(database, 0o600);
    };

    await writeVersion(CURRENT_SQLITE_SCHEMA_VERSION);

    const compatible = await createBackup(
      {
        home,
        agent: join(home, '.pi/agent'),
        platform: hostPlatform(),
        now: () => new Date(2026, 10, 20, 9, 0, 0),
      },
      'upgrade',
      '0.2.0 (bbbbbbb)',
    );

    await writeVersion(CURRENT_SQLITE_SCHEMA_VERSION + 1);

    const incompatible = await createBackup(
      {
        home,
        agent: join(home, '.pi/agent'),
        platform: hostPlatform(),
        now: () => new Date(2026, 10, 21, 9, 0, 0),
      },
      'upgrade',
      '0.3.0 (ccccccc)',
    );

    await writeState(home, { build: '0.3.0 (ccccccc)' });

    const beforeMtime = (await stat(database)).mtimeMs;
    const launchedAt = Date.now();

    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        fileURLToPath(new URL('./daemon.ts', import.meta.url)),
        DESKTOP_RUNTIME.ownerEnvironmentReady,
        '--resources',
        join(home, 'missing-resources'),
      ],
      {
        env: { HOME: home, USERPROFILE: home, TMPDIR: home, PATH: '/usr/bin:/bin' },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code, out + error).toBe(1);
    expect(out + error).toContain('This data was upgraded by a newer Visor.');
    expect(out + error).toContain(`Nov 20, 2026 (${compatible.name})`);
    expect(out + error).not.toContain(incompatible.name);
    expect(out + error).not.toContain('Check owner login shell configuration');
    expect(await readStartupError(profile, launchedAt)).toMatchObject({
      code: 'newer-storage',
      message: 'This data was upgraded by a newer Visor.',
      detail: expect.stringContaining(compatible.name),
    });
    expect(await backupNames(home)).toEqual([compatible.name, incompatible.name]);
    expect(readState(home).build).toBe('0.3.0 (ccccccc)');
    expect((await stat(database)).mtimeMs).toBe(beforeMtime);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

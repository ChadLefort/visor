import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ensureBackend } from './launch';
import {
  BackendStartupRefusalError,
  clearStartupError,
  readStartupError,
  writeStartupError,
} from './startup-error';

const roots: string[] = [];

const privateRoot = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-startup-error-')));

  roots.push(root);
  await chmod(root, 0o700);

  return root;
};

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

test('reads only fresh private startup refusals and clears them cleanly', async () => {
  const root = await privateRoot();

  const payload = {
    code: 'newer-storage' as const,
    message: 'This data was upgraded by a newer Visor.',
    detail: 'Install that version.',
  };

  await writeStartupError(root, payload, () => 2000);
  expect(await readStartupError(root, 2000)).toEqual({ ...payload, at: 2000 });
  expect(await readStartupError(root, 2001)).toBeUndefined();

  const file = join(root, 'runtime/startup-error.json');

  await chmod(file, 0o644);
  expect(await readStartupError(root, 0)).toBeUndefined();

  await clearStartupError(root);
  expect(await Bun.file(file).exists()).toBe(false);

  const outside = join(root, 'outside.json');

  await writeFile(outside, JSON.stringify({ ...payload, at: 3000 }), { mode: 0o600 });
  await mkdir(join(root, 'runtime'), { recursive: true, mode: 0o700 });
  await symlink(outside, file);
  expect(await readStartupError(root, 0)).toBeUndefined();
});

test('ensureBackend fails fast with BackendStartupRefusalError when the spawned daemon writes one', async () => {
  const root = await privateRoot();

  const refusal = {
    code: 'newer-storage' as const,
    message: 'This data was upgraded by a newer Visor.',
    detail: 'Install that version, or restore the backup from Nov 20, 2026.',
  };

  const started = Date.now();
  let caught: unknown;

  try {
    await ensureBackend(
      { root, resourcesPath: join(root, 'Visor.app'), daemonPath: join(root, 'daemon.ts') },
      {
        connect: async () => undefined,
        timeoutMs: 10_000,
        spawn: async () => {
          await writeStartupError(root, refusal);
        },
      },
    );
  } catch (error) {
    caught = error;
  }

  expect(Date.now() - started).toBeLessThan(3000);
  expect(caught).toBeInstanceOf(BackendStartupRefusalError);
  expect(caught).toMatchObject({ headline: refusal.message, detail: refusal.detail });
  expect(await readStartupError(root, 0)).toBeUndefined();
});

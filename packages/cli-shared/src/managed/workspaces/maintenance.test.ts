import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  acquireWorkspaceMaintenance,
  acquireWorkspaceProfile,
} from '@visor/cli-shared/managed/workspaces/maintenance';

let cwd: string;

const stateDirectory = () =>
  join(
    tmpdir(),
    'visor',
    'nx-workspaces',
    createHash('sha256').update(resolve(cwd)).digest('hex').slice(0, 16),
  );

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
  await rm(stateDirectory(), { recursive: true, force: true });
});

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'visor-nx-guard-test-'));
});

describe('Workspace maintenance ownership', () => {
  it('blocks maintenance while a managed profile is running', async () => {
    const profile = await acquireWorkspaceProfile(cwd);

    expect(profile.ok).toBe(true);

    try {
      await expect(acquireWorkspaceMaintenance(cwd)).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('dev profiles are running'),
      });
    } finally {
      if (profile.ok) await profile.data();
    }
  });

  it('blocks profiles while maintenance is running', async () => {
    const maintenance = await acquireWorkspaceMaintenance(cwd);

    expect(maintenance.ok).toBe(true);

    try {
      await expect(acquireWorkspaceProfile(cwd)).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('Workspace maintenance is in progress'),
      });
    } finally {
      if (maintenance.ok) await maintenance.data();
    }
  });

  it('allows maintenance after a managed profile stops', async () => {
    const profile = await acquireWorkspaceProfile(cwd);

    expect(profile.ok).toBe(true);

    if (profile.ok) await profile.data();

    const maintenance = await acquireWorkspaceMaintenance(cwd);

    expect(maintenance.ok).toBe(true);

    if (maintenance.ok) await maintenance.data();
  });

  it('rejects a concurrent maintenance operation from the same process', async () => {
    const outer = await acquireWorkspaceMaintenance(cwd);
    let releaseOuter: (() => Promise<void>) | undefined;

    if (outer.ok) releaseOuter = outer.data;

    expect(releaseOuter).toBeDefined();

    try {
      const nested = await acquireWorkspaceMaintenance(cwd);

      expect(nested).toEqual({
        ok: false,
        error: expect.stringContaining('maintenance is already in progress'),
      });

      if (nested.ok) await nested.data();

      await expect(acquireWorkspaceProfile(cwd)).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('Workspace maintenance is in progress'),
      });
    } finally {
      await releaseOuter?.();
    }
  });

  it('removes a marker once its PID belongs to another process', async () => {
    const directory = join(stateDirectory(), 'profiles');
    const path = join(directory, 'stale.json');

    await mkdir(directory, { recursive: true });
    await writeFile(path, JSON.stringify({ pid: process.pid, started: 'long ago' }));

    const maintenance = await acquireWorkspaceMaintenance(cwd);

    if (maintenance.ok) await maintenance.data();

    expect(maintenance.ok).toBe(true);
    expect(existsSync(path)).toBe(false);
  });
});

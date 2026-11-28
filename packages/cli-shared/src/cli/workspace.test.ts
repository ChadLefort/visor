import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  openQueuedWorkspace,
  openWorkspace,
  queueWorkspace,
} from '@visor/cli-shared/cli/workspace';

import { restoreEnv } from '../env.fixture';

const originalEnv = { ...process.env };

let config: string;
let cdFile: string;

beforeEach(() => {
  config = mkdtempSync(join(tmpdir(), 'workspace-'));
  process.env['XDG_CONFIG_HOME'] = config;
  process.env['HERDR_ENV'] = '';
  process.env['TMUX'] = '';
  cdFile = join(config, 'visor-cd.test');
  process.env['VISOR_CD_FILE'] = cdFile;
  spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  restoreEnv(originalEnv);
  mock.restore();
  rmSync(config, { recursive: true, force: true });
});

describe('openWorkspace', () => {
  it("leaves the path in the shell wrapper's file for this run outside a multiplexer", async () => {
    await expect(openWorkspace('/repo.worktrees/PROJ-1')).resolves.toBe('cd');
    expect(readFileSync(cdFile, 'utf8')).toBe('/repo.worktrees/PROJ-1');
    expect(existsSync(join(config, 'visor', 'cd-target'))).toBe(false);
  });

  it('writes nothing without the shell wrapper', async () => {
    delete process.env['VISOR_CD_FILE'];
    await expect(openWorkspace('/repo.worktrees/PROJ-1')).resolves.toBe('cd');
    expect(existsSync(cdFile)).toBe(false);
  });

  it('opens a worktree the TUI queued once, after it exits', async () => {
    queueWorkspace('/repo.worktrees/PROJ-2');
    await openQueuedWorkspace();
    expect(readFileSync(cdFile, 'utf8')).toBe('/repo.worktrees/PROJ-2');

    rmSync(cdFile);
    await openQueuedWorkspace();
    expect(existsSync(cdFile)).toBe(false);
  });
});

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appendHistory, formatDuration, loadHistory } from '@visor/cli-shared/cli/history';

import { restoreEnv } from '../env.fixture';

const originalEnv = { ...process.env };

let tempDir: string;

const historyFile = () => join(tempDir, 'visor', 'outside', 'history.json');

beforeAll(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'cli-history-test-'));
  mkdirSync(join(tempDir, 'visor', 'outside'), { recursive: true });
  process.env['XDG_CONFIG_HOME'] = tempDir;
});

afterAll(async () => {
  restoreEnv(originalEnv);
  await rm(tempDir, { recursive: true, force: true });
});

describe('loadHistory', () => {
  it('returns empty array when file does not exist', () => {
    expect(loadHistory('outside')).toEqual([]);
  });

  it('returns empty array for corrupt JSON', () => {
    writeFileSync(historyFile(), 'not json');
    expect(loadHistory('outside')).toEqual([]);
  });

  it('returns empty array for non-array JSON', () => {
    writeFileSync(historyFile(), '{"foo": "bar"}');
    expect(loadHistory('outside')).toEqual([]);
  });

  it('loads valid history entries', () => {
    const entries = [
      {
        command: 'visor web start',
        target: 'web',
        type: 'run',
        env: 'local',
        timestamp: '2025-01-01T00:00:00.000Z',
        duration: 5000,
        exitCode: 0,
      },
    ];

    writeFileSync(historyFile(), JSON.stringify(entries));

    const result = loadHistory('outside');

    expect(result).toHaveLength(1);
    expect(result[0].command).toBe('visor web start');
    expect(result[0].type).toBe('run');
  });

  it('skips invalid entries but keeps valid ones', () => {
    const entries = [
      { command: 'visor web start', type: 'run', timestamp: '2025-01-01T00:00:00.000Z' },
      { invalid: true },
      { command: 'visor api start', type: 'run', timestamp: '2025-01-01T00:01:00.000Z' },
    ];

    writeFileSync(historyFile(), JSON.stringify(entries));

    const result = loadHistory('outside');

    expect(result).toHaveLength(2);
  });
});

describe('appendHistory', () => {
  beforeEach(() => {
    try {
      unlinkSync(historyFile());
    } catch {
      // Nothing to remove yet.
    }
  });

  it('creates file and writes first entry', async () => {
    appendHistory('outside', {
      command: 'visor web start',
      target: 'web',
      type: 'run',
      env: 'local',
      timestamp: '2025-01-01T00:00:00.000Z',
      duration: 3000,
      exitCode: 0,
    });

    const raw = await readFile(historyFile(), 'utf-8');
    const parsed = JSON.parse(raw);

    expect(parsed).toHaveLength(1);
    expect(parsed[0].command).toBe('visor web start');
  });

  it('appends to existing history', () => {
    appendHistory('outside', {
      command: 'visor web start',
      type: 'run',
      timestamp: '2025-01-01T00:00:00.000Z',
    });

    appendHistory('outside', {
      command: 'visor api start',
      type: 'run',
      timestamp: '2025-01-01T00:01:00.000Z',
    });

    const result = loadHistory('outside');

    expect(result).toHaveLength(2);
    expect(result[1].command).toBe('visor api start');
  });

  it('caps history at 200 entries', () => {
    const entries = Array.from({ length: 199 }, (_, i) => ({
      command: `visor cmd-${i}`,
      type: 'run' as const,
      timestamp: new Date(i * 1000).toISOString(),
    }));

    writeFileSync(historyFile(), JSON.stringify(entries));

    appendHistory('outside', {
      command: 'visor cmd-199',
      type: 'run',
      timestamp: new Date(199000).toISOString(),
    });

    const result = loadHistory('outside');

    expect(result).toHaveLength(200);

    // Add one more to trigger cap
    appendHistory('outside', {
      command: 'visor cmd-200',
      type: 'run',
      timestamp: new Date(200000).toISOString(),
    });

    const capped = loadHistory('outside');

    expect(capped).toHaveLength(200);
    expect(capped[capped.length - 1].command).toBe('visor cmd-200');
    expect(capped[0].command).toBe('visor cmd-1');
  });
});

describe('formatDuration', () => {
  it('returns "< 1s" for sub-second durations', () => {
    expect(formatDuration(500)).toBe('< 1s');
    expect(formatDuration(0)).toBe('< 1s');
    expect(formatDuration(999)).toBe('< 1s');
  });

  it('returns seconds only when under a minute', () => {
    expect(formatDuration(1000)).toBe('1s');
    expect(formatDuration(5000)).toBe('5s');
    expect(formatDuration(59000)).toBe('59s');
  });

  it('returns minutes and seconds', () => {
    expect(formatDuration(60000)).toBe('1m 0s');
    expect(formatDuration(90000)).toBe('1m 30s');
    expect(formatDuration(135000)).toBe('2m 15s');
  });

  it('handles large durations', () => {
    expect(formatDuration(3600000)).toBe('60m 0s');
  });
});

import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { restoreEnv } from '../env.fixture';
import {
  readAnthropicUsageCache,
  recordAnthropicRateLimit,
} from '../features/ai-usage/auth/anthropic-cache';
import type { ProviderResult } from '../features/ai-usage/types';
import { readState, sharedStatePath, statePath, writeState } from './state';

let home: string;
const original = { ...process.env };

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'pi-cli-state-'));
  process.env.XDG_CONFIG_HOME = join(home, 'config');
  process.env.XDG_CACHE_HOME = join(home, 'cache');
});

afterEach(async () => {
  restoreEnv(original);
  await rm(home, { recursive: true, force: true });
});

it('keeps each CLI configuration under Visor without overwriting the app config', async () => {
  const root = join(home, 'config/visor');

  await mkdir(root, { recursive: true });
  await writeFile(join(root, 'config.json'), 'app-settings');

  for (const cli of ['outside', 'default'] as const) {
    expect(statePath(cli, 'config.json')).toBe(join(root, cli, 'config.json'));
    writeState(cli, 'config.json', cli);
    expect(readState(cli, 'config.json')).toBe(cli);
    expect(sharedStatePath('managed-ports.json')).toBe(join(root, 'managed-ports.json'));
    expect(sharedStatePath('managed-proxy')).toBe(join(root, 'managed-proxy'));
  }

  expect(await readFile(join(root, 'config.json'), 'utf8')).toBe('app-settings');
  expect(await readFile(join(root, 'outside/config.json'), 'utf8')).toBe('outside');
  expect(await readFile(join(root, 'default/config.json'), 'utf8')).toBe('default');
});

it('defaults to the standard Visor config and cache directories without XDG overrides', async () => {
  process.env.HOME = home;
  delete process.env.XDG_CONFIG_HOME;
  delete process.env.XDG_CACHE_HOME;
  expect(statePath('default', 'config.json')).toBe(join(home, '.config/visor/default/config.json'));
  expect(sharedStatePath('managed-proxy')).toBe(join(home, '.config/visor/managed-proxy'));
  recordAnthropicRateLimit(120, 'anthropic-usage');

  const cache = JSON.parse(await readFile(join(home, '.cache/visor/anthropic-usage.json'), 'utf8'));

  expect(cache.failures).toBe(1);
});

it('reads the usage cache from the Visor cache directory and keeps the last result through a rate limit', async () => {
  const root = join(home, 'cache/visor');

  const last = {
    result: {
      id: 'anthropic',
      family: 'anthropic',
      name: 'Anthropic',
      status: 'success',
      limits: [],
    } satisfies ProviderResult,
    fetchedAt: 123,
  };

  await mkdir(root, { recursive: true });
  await writeFile(
    join(root, 'anthropic-usage.json'),
    JSON.stringify({ failures: 2, blockedUntil: 456, last }),
  );
  expect(readAnthropicUsageCache('anthropic-usage')).toEqual({
    failures: 2,
    blockedUntil: 456,
    last,
  });
  recordAnthropicRateLimit(0, 'anthropic-usage');
  expect(readAnthropicUsageCache('anthropic-usage')).toMatchObject({ last });
});

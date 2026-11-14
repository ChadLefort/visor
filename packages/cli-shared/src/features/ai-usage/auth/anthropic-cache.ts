import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { sharedDirectory } from '@visor/cli-shared/cli/state';
import { writeJsonFile } from '@visor/cli-shared/utils/json-file';

import type { ProviderResult } from '../types';
import { readJsonFile } from './json';

// Anthropic's usage endpoint is rate limited across clients sharing an account (Claude Code, Pi, Visor, visor).
// Keep the last good result and backoff on disk so each new process doesn't spend a request.
const MIN_REFRESH_MS = 60_000;
const BACKOFF_BASE_MS = 60_000;
const MAX_BACKOFF_MS = 15 * 60_000;

type AnthropicUsageCache = {
  last?: { result: ProviderResult; fetchedAt: number };
  failures: number;
  blockedUntil: number;
};

// Each login keeps its own slot: Pi's Anthropic login and Claude Code's can be different accounts.
export type AnthropicUsageSlot = 'anthropic-usage' | 'claude-code-usage';

const cachePath = (slot: AnthropicUsageSlot) =>
  join(sharedDirectory(process.env.XDG_CACHE_HOME || join(homedir(), '.cache')), `${slot}.json`);

const isResult = (value: unknown): value is ProviderResult =>
  Boolean(value) && typeof value === 'object' && (value as ProviderResult).status === 'success';

// The cache only saves a request: one that can't be read is as good as none.
const readCache = (slot: AnthropicUsageSlot) => {
  try {
    return readJsonFile(cachePath(slot));
  } catch {
    return null;
  }
};

export const readAnthropicUsageCache = (
  slot: AnthropicUsageSlot = 'anthropic-usage',
): AnthropicUsageCache => {
  const data = readCache(slot);
  const last = data?.last as AnthropicUsageCache['last'] | undefined;

  return {
    ...(last && isResult(last.result) && typeof last.fetchedAt === 'number' ? { last } : {}),
    failures: typeof data?.failures === 'number' ? data.failures : 0,
    blockedUntil: typeof data?.blockedUntil === 'number' ? data.blockedUntil : 0,
  };
};

const write = (cache: AnthropicUsageCache, slot: AnthropicUsageSlot) => {
  const path = cachePath(slot);

  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch {
    // Usage remains available without its optional credential cache directory.

    return;
  }

  writeJsonFile(path, cache);
};

export const isAnthropicUsageFresh = (cache: AnthropicUsageCache, now = Date.now()) =>
  Boolean(cache.last && now - cache.last.fetchedAt < MIN_REFRESH_MS);

export const recordAnthropicSuccess = (
  result: ProviderResult,
  slot: AnthropicUsageSlot = 'anthropic-usage',
) => {
  write({ last: { result, fetchedAt: Date.now() }, failures: 0, blockedUntil: 0 }, slot);
};

/** Backs off 1, 2, 4… minutes up to 15, or longer when Anthropic asks for it. Returns when to try again. */
export const recordAnthropicRateLimit = (
  retryAfterSeconds = 0,
  slot: AnthropicUsageSlot = 'anthropic-usage',
) => {
  const cache = readAnthropicUsageCache(slot);
  const failures = cache.failures + 1;

  const backoff = Math.max(
    Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), MAX_BACKOFF_MS),
    retryAfterSeconds * 1000,
  );

  const blockedUntil = Date.now() + backoff;

  write({ ...cache, failures, blockedUntil }, slot);

  return blockedUntil;
};

export const formatCacheAge = (fetchedAt: number): string => {
  const minutes = Math.max(1, Math.round((Date.now() - fetchedAt) / 60_000));

  return minutes === 1 ? '1 min ago' : `${minutes} min ago`;
};

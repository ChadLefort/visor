import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { sharedDirectory } from '@visor/cli-shared/cli/state';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import { z } from 'zod';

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

const SuccessSchema = z.object({ status: z.literal('success') });

const CacheSchema = z.object({
  last: z
    .object({
      result: z.custom<ProviderResult>((value) => SuccessSchema.safeParse(value).success),
      fetchedAt: z.number(),
    })
    .optional()
    .catch(undefined),
  failures: z.number().catch(0),
  blockedUntil: z.number().catch(0),
});

const readCache = (slot: AnthropicUsageSlot) => {
  try {
    return readJsonFile(cachePath(slot));
  } catch {
    return null;
  }
};

export const readAnthropicUsageCache = (
  slot: AnthropicUsageSlot = 'anthropic-usage',
): AnthropicUsageCache => CacheSchema.parse(readCache(slot) ?? {});

const write = (cache: AnthropicUsageCache, slot: AnthropicUsageSlot) => {
  const path = cachePath(slot);

  try {
    mkdirSync(dirname(path), { recursive: true });
    writeJsonFile(path, cache);
  } catch {
    // The cache only spares requests, so a usage reading never fails over it.
  }
};

export const isAnthropicUsageFresh = (cache: AnthropicUsageCache, now = Date.now()) =>
  Boolean(cache.last && now - cache.last.fetchedAt < MIN_REFRESH_MS);

export const recordAnthropicSuccess = (
  result: ProviderResult,
  slot: AnthropicUsageSlot = 'anthropic-usage',
) => {
  write({ last: { result, fetchedAt: Date.now() }, failures: 0, blockedUntil: 0 }, slot);
};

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

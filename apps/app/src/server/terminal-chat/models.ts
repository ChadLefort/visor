import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord, text } from '@visor/shared/json-shape';
import type { TerminalChatHarness, TerminalChatModel } from '@visor/shared/terminal-chat';

import { which } from '@/server/setup/search-path';

const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const AGY_MODELS_TIMEOUT_MS = 10_000;

const CLAUDE_MODELS: readonly TerminalChatModel[] = [
  { id: 'opus', label: 'Claude Opus' },
  { id: 'sonnet', label: 'Claude Sonnet' },
  { id: 'haiku', label: 'Claude Haiku' },
  { id: 'opusplan', label: 'Opus Plan' },
];

const CODEX_FALLBACK_MODELS: readonly TerminalChatModel[] = [
  { id: 'gpt-5.4', label: 'GPT-5.4' },
  { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex' },
  { id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex' },
  { id: 'o3', label: 'o3' },
  { id: 'o4-mini', label: 'o4-mini' },
];

const ANTIGRAVITY_FALLBACK_MODELS: readonly TerminalChatModel[] = [
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
  { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
  { id: 'gemini-3.8-flash-high', label: 'Gemini 3.8 Flash (High)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
];

const stripAnsi = (value: string) => Bun.stripANSI(value);

/** Parses `agy models` table lines (`<id>   <Label>`) while discarding spinner frames. */
export const parseAgyModelsOutput = (output: string): TerminalChatModel[] => {
  const models: TerminalChatModel[] = [];
  const seen = new Set<string>();

  for (const rawLine of output.split('\n')) {
    const cleaned = stripAnsi(rawLine.split('\r').at(-1) ?? '').trim();

    if (!cleaned || cleaned.startsWith('Fetching ')) continue;

    const match = /^([a-z0-9][a-z0-9._:/-]{1,80})\s{2,}(.+)$/.exec(cleaned);

    if (!match) continue;

    const [, id, label] = match;

    if (!id || !label || seen.has(id)) continue;

    seen.add(id);
    models.push({ id, label: label.trim() });
  }

  return models;
};

const runAgyModelsCli = async (): Promise<string> => {
  const bin = which('agy');

  if (!bin) return '';

  const proc = Bun.spawn([bin, 'models'], {
    stdout: 'pipe',
    stderr: 'ignore',
    timeout: AGY_MODELS_TIMEOUT_MS,
  });

  const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);

  return code === 0 ? output : '';
};

export const parseCodexModelsCache = (raw: string): TerminalChatModel[] => {
  try {
    const parsed: unknown = JSON.parse(raw);

    if (!isRecord(parsed) || !Array.isArray(parsed.models)) return [];

    const models: TerminalChatModel[] = [];
    const seen = new Set<string>();

    for (const entry of parsed.models) {
      if (!isRecord(entry)) continue;

      const id = text(entry.slug) || text(entry.id);

      if (!id || seen.has(id)) continue;

      seen.add(id);
      models.push({ id, label: text(entry.display_name) || text(entry.name) || id });
    }

    return models;
  } catch {
    return [];
  }
};

const readCodexModels = async (home: string): Promise<TerminalChatModel[]> => {
  const raw = await readFile(join(home, '.codex', 'models_cache.json'), 'utf8').catch(() => '');
  const parsed = raw ? parseCodexModelsCache(raw) : [];

  return parsed.length > 0 ? parsed : [...CODEX_FALLBACK_MODELS];
};

/** Ensures the currently active model always appears in the switcher list. */
export const mergeActiveModel = (
  models: readonly TerminalChatModel[],
  activeModel: string | undefined,
): TerminalChatModel[] => {
  const trimmed = activeModel?.trim();

  if (!trimmed || models.some((entry) => entry.id === trimmed)) return [...models];

  return [{ id: trimmed, label: trimmed }, ...models];
};

export type TerminalModelCatalogOptions = {
  runAgyModels?: () => Promise<string>;
  piModels?: () => Promise<TerminalChatModel[]>;
  ttlMs?: number;
};

type CacheEntry = {
  models: TerminalChatModel[];
  expiresAt: number;
};

export const createTerminalModelCatalog = ({
  runAgyModels = runAgyModelsCli,
  piModels,
  ttlMs = DEFAULT_CACHE_TTL_MS,
}: TerminalModelCatalogOptions = {}) => {
  const cache = new Map<TerminalChatHarness, CacheEntry>();
  const inflight = new Map<TerminalChatHarness, Promise<TerminalChatModel[]>>();

  const fallbackFor = (harness: TerminalChatHarness): TerminalChatModel[] => {
    switch (harness) {
      case 'claude':
        return [...CLAUDE_MODELS];
      case 'codex':
        return [...CODEX_FALLBACK_MODELS];
      case 'antigravity':
        return [...ANTIGRAVITY_FALLBACK_MODELS];
      case 'pi':
        return [];
    }
  };

  const fetchFor = async (
    harness: TerminalChatHarness,
    home: string,
  ): Promise<TerminalChatModel[]> => {
    switch (harness) {
      case 'claude':
        return [...CLAUDE_MODELS];
      case 'codex':
        return readCodexModels(home);
      case 'antigravity': {
        const parsed = parseAgyModelsOutput(await runAgyModels().catch(() => ''));

        return parsed.length > 0 ? parsed : [...ANTIGRAVITY_FALLBACK_MODELS];
      }
      case 'pi':
        return (await piModels?.().catch(() => [])) ?? [];
    }
  };

  /** Returns cached models immediately and refreshes asynchronously in the background when stale. */
  const peek = (
    harness: TerminalChatHarness,
    home: string,
    activeModel: string | undefined,
    onLoaded?: () => void,
  ): TerminalChatModel[] => {
    const now = Date.now();
    const cached = cache.get(harness);

    if (cached && cached.expiresAt > now) return mergeActiveModel(cached.models, activeModel);

    if (!inflight.has(harness)) {
      const task = fetchFor(harness, home)
        .then((models) => {
          cache.set(harness, { models, expiresAt: Date.now() + ttlMs });

          return models;
        })
        .finally(() => {
          inflight.delete(harness);
          onLoaded?.();
        });

      inflight.set(harness, task);
    }

    return mergeActiveModel(cached?.models ?? fallbackFor(harness), activeModel);
  };

  return { peek };
};

export type TerminalModelCatalog = ReturnType<typeof createTerminalModelCatalog>;

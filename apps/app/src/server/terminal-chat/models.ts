import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord, text } from '@visor/shared/json-shape';
import type { TerminalChatHarness, TerminalChatModel } from '@visor/shared/terminal-chat';

import { which } from '@/server/setup/search-path';

import { parseOpenCodeModelState } from './adapters/opencode';

const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const FAILURE_CACHE_TTL_MS = 15_000;
const CLI_MODELS_TIMEOUT_MS = 10_000;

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

// Claude has a 1M window from Opus and Sonnet 4.6 on and 200k before; an alias like `opus` is the latest.
const claudeWindow = (model: string) => {
  const version = /claude-(?:[a-z]+-)?(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model);

  if (!version) return 1_000_000;

  const major = Number(version[1]);
  const minor = Number(version[2] ?? 0);

  return major > 4 || (major === 4 && minor >= 6) ? 1_000_000 : 200_000;
};

/** The context window a harness's model reads, when its transcript doesn't say. */
export const contextWindowOf = (harness: TerminalChatHarness, model?: string): number | null => {
  const lower = (model ?? '').toLowerCase();

  if (lower.includes('[1m]') || lower.includes('gemini') || harness === 'antigravity')
    return 1_000_000;

  if (lower.includes('claude') || harness === 'claude') return claudeWindow(lower);

  if (
    lower.includes('gpt-5') ||
    lower.includes('gpt-6') ||
    lower.includes('codex') ||
    harness === 'codex'
  )
    return 272_000;

  if (lower.includes('o3') || lower.includes('o4') || lower.includes('gpt-4')) return 200_000;

  return null;
};

const parseCliModelLines = (
  output: string,
  parseLine: (cleaned: string) => TerminalChatModel | undefined,
): TerminalChatModel[] => {
  const models: TerminalChatModel[] = [];
  const seen = new Set<string>();

  for (const rawLine of output.split('\n')) {
    const cleaned = Bun.stripANSI(rawLine.split('\r').at(-1) ?? '').trim();

    if (!cleaned) continue;

    const parsed = parseLine(cleaned);

    if (!parsed || seen.has(parsed.id)) continue;

    seen.add(parsed.id);
    models.push(parsed);
  }

  return models;
};

/** Parses `agy models` table lines (`<id>   <Label>`) while discarding spinner frames. */
export const parseAgyModelsOutput = (output: string): TerminalChatModel[] =>
  parseCliModelLines(output, (cleaned) => {
    if (cleaned.startsWith('Fetching ')) return undefined;

    const match = /^([a-z0-9][a-z0-9._:/-]{1,80})\s{2,}(.+)$/.exec(cleaned);
    const [, id, label] = match ?? [];

    return id && label ? { id, label: label.trim() } : undefined;
  });

const runCliModels = async (command: string): Promise<string> => {
  const bin = which(command);

  if (!bin) return '';

  const proc = Bun.spawn([bin, 'models'], {
    stdout: 'pipe',
    stderr: 'ignore',
    timeout: CLI_MODELS_TIMEOUT_MS,
  });

  const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);

  return code === 0 ? output : '';
};

/** Parses `opencode models` lines (`<provider>/<model>`) while discarding ANSI and status noise. */
export const parseOpenCodeModelsOutput = (output: string): TerminalChatModel[] =>
  parseCliModelLines(output, (cleaned) => {
    if (/\s/.test(cleaned)) return undefined;

    const slash = cleaned.indexOf('/');

    return slash > 0 && slash < cleaned.length - 1
      ? { id: cleaned, label: cleaned.slice(slash + 1) }
      : undefined;
  });

const readOpenCodeStateModels = async (home: string): Promise<TerminalChatModel[]> => {
  const raw = await readFile(join(home, '.local', 'state', 'opencode', 'model.json'), 'utf8').catch(
    () => '',
  );

  return raw ? parseOpenCodeModelState(raw) : [];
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

const readCodexModels = async (
  home: string,
): Promise<{ models: TerminalChatModel[]; discovered: boolean }> => {
  const raw = await readFile(join(home, '.codex', 'models_cache.json'), 'utf8').catch(() => '');
  const parsed = raw ? parseCodexModelsCache(raw) : [];

  return parsed.length > 0
    ? { models: parsed, discovered: true }
    : { models: [...CODEX_FALLBACK_MODELS], discovered: false };
};

export const canonicalModelId = (
  models: readonly TerminalChatModel[],
  activeModel: string | undefined,
): string | undefined => {
  const trimmed = activeModel?.trim();

  if (!trimmed) return undefined;

  const matched = models.find((entry) => entry.id === trimmed || entry.label === trimmed);

  return matched ? matched.id : trimmed;
};

const formatActiveModelLabel = (model: string): string => {
  const claude = /^claude-(opus|sonnet|haiku)-(\d+)[.-](\d+)(?:-\d{8})?$/i.exec(model);

  if (claude) {
    const [, family, major, minor] = claude;

    if (family)
      return `${family[0]?.toUpperCase()}${family.slice(1).toLowerCase()} ${major}.${minor}`;
  }

  return model;
};

const resolveActiveModels = (
  base: readonly TerminalChatModel[],
  activeModel: string | undefined,
): { models: TerminalChatModel[]; model: string | undefined } => {
  const model = canonicalModelId(base, activeModel);

  const models =
    !model || base.some((entry) => entry.id === model)
      ? [...base]
      : [{ id: model, label: formatActiveModelLabel(model) }, ...base];

  return { models, model };
};

export const mergeActiveModel = (
  models: readonly TerminalChatModel[],
  activeModel: string | undefined,
): TerminalChatModel[] => resolveActiveModels(models, activeModel).models;

export type TerminalModelCatalogOptions = {
  runAgyModels?: () => Promise<string>;
  runOpenCodeModels?: () => Promise<string>;
  piModels?: () => Promise<TerminalChatModel[]>;
  ttlMs?: number;
  failureTtlMs?: number;
};

type CacheEntry = {
  models: TerminalChatModel[];
  expiresAt: number;
};

type FetchResult = {
  models: TerminalChatModel[];
  discovered: boolean;
};

const fallbackFor = (harness: TerminalChatHarness): TerminalChatModel[] => {
  switch (harness) {
    case 'claude':
      return [...CLAUDE_MODELS];
    case 'codex':
      return [...CODEX_FALLBACK_MODELS];
    case 'antigravity':
      return [...ANTIGRAVITY_FALLBACK_MODELS];
    case 'pi':
    case 'opencode':
      return [];
  }
};

const fetchHarnessModels = async (
  harness: TerminalChatHarness,
  home: string,
  sources: Required<Pick<TerminalModelCatalogOptions, 'runAgyModels' | 'runOpenCodeModels'>> &
    Pick<TerminalModelCatalogOptions, 'piModels'>,
): Promise<FetchResult> => {
  switch (harness) {
    case 'claude':
      return { models: [...CLAUDE_MODELS], discovered: true };
    case 'codex':
      return readCodexModels(home);
    case 'antigravity': {
      const parsed = parseAgyModelsOutput(await sources.runAgyModels().catch(() => ''));

      return parsed.length > 0
        ? { models: parsed, discovered: true }
        : { models: [...ANTIGRAVITY_FALLBACK_MODELS], discovered: false };
    }
    case 'pi': {
      const models = (await sources.piModels?.().catch(() => [])) ?? [];

      return { models, discovered: models.length > 0 };
    }
    case 'opencode': {
      const cliModels = parseOpenCodeModelsOutput(
        await sources.runOpenCodeModels().catch(() => ''),
      );

      if (cliModels.length > 0) return { models: cliModels, discovered: true };

      return { models: await readOpenCodeStateModels(home), discovered: false };
    }
  }
};

export const createTerminalModelCatalog = ({
  runAgyModels = () => runCliModels('agy'),
  runOpenCodeModels = () => runCliModels('opencode'),
  piModels,
  ttlMs = DEFAULT_CACHE_TTL_MS,
  failureTtlMs = FAILURE_CACHE_TTL_MS,
}: TerminalModelCatalogOptions = {}) => {
  const cache = new Map<TerminalChatHarness, CacheEntry>();
  const inflight = new Map<TerminalChatHarness, Promise<FetchResult>>();
  const sources = { runAgyModels, runOpenCodeModels, piModels };

  /** Returns cached models immediately and refreshes asynchronously in the background when stale. */
  const peek = (
    harness: TerminalChatHarness,
    home: string,
    activeModel: string | undefined,
    onLoaded?: () => void,
  ): { models: TerminalChatModel[]; model: string | undefined } => {
    const now = Date.now();
    const cached = cache.get(harness);

    if (cached && cached.expiresAt > now) return resolveActiveModels(cached.models, activeModel);

    if (!inflight.has(harness)) {
      const task = fetchHarnessModels(harness, home, sources)
        .then((result) => {
          const entryTtl = result.discovered ? ttlMs : Math.min(ttlMs, failureTtlMs);

          cache.set(harness, { models: result.models, expiresAt: Date.now() + entryTtl });

          return result;
        })
        .finally(() => {
          inflight.delete(harness);
          onLoaded?.();
        });

      inflight.set(harness, task);
    }

    return resolveActiveModels(cached?.models ?? fallbackFor(harness), activeModel);
  };

  return { peek };
};

export type TerminalModelCatalog = ReturnType<typeof createTerminalModelCatalog>;
